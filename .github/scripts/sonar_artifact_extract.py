#!/usr/bin/env python3
"""Validate the build artifact: place the compiled classes and check the client lcov report.

Runs in the secret-bearing scan job. The archive is attacker-controlled for pull
requests, so it is checked member by member before anything is written to the
workspace. The allowlist is the `sonar.java.binaries` list of the TRUSTED copy of
sonar-project.properties, so there is no second list to drift.

The lcov coverage report is untrusted data too. It is read line by line against a fixed
grammar, every `SF:` path must name a regular, non-link source file of the analysed tree,
and only the lines the scanner needs are written to the canonical copy that the scanner
gets (never the artifact file). The report is checked before anything is placed.

Every CLI path is canonicalised and confined before use: --properties, --archive,
--staging, --lcov and --lcov-out must resolve inside $RUNNER_TEMP, --workspace inside
$GITHUB_WORKSPACE.

Limits: this guarantees that only regular files and directories under the allowed
`target/` dirs are placed. It says nothing about whether the class files themselves
are benign; the scanner parses them as data. The path confinement is a guard on the
arguments only; it does not make the archive contents trustworthy.

Limits of the lcov check: it proves that the report is well-formed and bounded, and that
every `SF` path names a regular, non-link file in the trusted job's workspace at the
moment of the check. At that moment the workspace is the trusted job's own fresh checkout
of the analysed commit and nothing has been extracted into it yet, on a case-sensitive
Linux runner; membership in the commit is not checked separately. The guarantee holds only
while nothing else writes below `client/` during the scan. It does not prove the hit counts
are true: the build job runs PR code and can write any numbers, as it can for jacoco.xml.
Coverage of a pull request is therefore as trustworthy as the pull request's own build.
"""

import argparse
import os
import re
import stat
import sys
import tarfile
import tempfile
from typing import List, Optional, Sequence, Set, TextIO

BINARIES_KEY = "sonar.java.binaries"
ALLOWED_DIR_RE = re.compile(r"^server/api-service/[A-Za-z0-9._/-]+/target$")
MAX_MEMBERS = 200_000
MAX_TOTAL_BYTES = 3 * 1024 ** 3
MIN_PYTHON = (3, 12)
ENV_TEMP_ROOT = "RUNNER_TEMP"
ENV_WORKSPACE_ROOT = "GITHUB_WORKSPACE"

# lcov report limits, with headroom over the real client report (1,613,504 bytes, 1382 records,
# 111,445 lines, longest line 104 bytes); the largest analysed code file is 2,902,000 bytes.
MAX_LCOV_BYTES = 64 * 1024 ** 2
MAX_LCOV_RECORDS = 20_000
MAX_LCOV_LINES = 2_000_000
MAX_LCOV_LINE_BYTES = 4096
MAX_LCOV_TOTAL_BYTES = 128 * 1024 ** 2
MAX_SOURCE_BYTES = 16 * 1024 ** 2
MAX_PATH_COMPONENT_BYTES = 255
# Longest piece of a path or line a message may quote.
MAX_ECHO = 200

# Allowed `SF:` paths, one pattern per measured area (later phases add one each).
LCOV_SOURCE_RES = (
    re.compile(r"client/packages/[A-Za-z0-9._-]+/src/[A-Za-z0-9._@/-]+\.(?:js|jsx|ts|tsx)"),
)
# The test patterns of `sonar.exclusions` (sonar-project.properties), hard-coded: Sonar does not
# analyse these files, so they must not supply the line data a report needs.
LCOV_TEST_PATH_RE = re.compile(
    r"(?:^|/)(?:__tests__|__mocks__)/|/src/test/|\.(?:test\.(?:ts|tsx|js|cjs|mjs)|spec\.(?:ts|tsx))$"
)
# Lines copied to the canonical copy (the lines the scanner's lcov sensor needs).
_LCOV_DA_RE = re.compile(r"DA:([0-9]{1,9}),([0-9]{1,9})")
_LCOV_BRDA_RE = re.compile(r"BRDA:([0-9]{1,9}),([0-9]{1,9}),([0-9]{1,9}),([0-9]{1,9}|-)")
# Lines that are checked and dropped (validator policy).
_LCOV_SKIP_RES = (
    re.compile(r"FN:[0-9]{1,9}(?:,[0-9]{1,9})?,.+"),
    re.compile(r"FNDA:[0-9]{1,9},.+"),
    re.compile(r"(?:FNF|FNH|LF|LH|BRF|BRH):[0-9]{1,9}"),
)
_LCOV_SF_PREFIX = "SF:"
_LCOV_END = "end_of_record"
_LCOV_TN = "TN:"

EXIT_OK = 0
EXIT_FAILURE = 1


class ExtractError(Exception):
    """Base class for every refusal made by this script."""


class PropertiesError(ExtractError):
    """sonar-project.properties is missing the binaries list or it is malformed."""


class ArchiveError(ExtractError):
    """The archive is malformed, exceeds limits, or lacks an expected directory."""


class MemberError(ExtractError):
    """A tar member has a forbidden type or name."""


class PlacementError(ExtractError):
    """The workspace cannot safely receive the extracted directories."""


class PathConfinementError(ExtractError):
    """A CLI path resolves outside the directory it must stay inside."""


class CoverageReportError(ExtractError):
    """Every refusal about the lcov coverage report."""


def confine_path(path: str, root: str, what: str) -> str:
    """Canonicalise `path` and require it to be `root` or inside it.

    Order matters: normalise with realpath (resolves `..` and symlinks), then compare
    against the realpath of the root with a trailing separator, so `/base-evil` does
    not pass for `/base`. The same helper is duplicated in sonar_resolve_target.py,
    because these scripts run with `python3 -I` and cannot import each other.
    """
    if not root:
        raise PathConfinementError(f"no trusted root directory for {what}")
    base = os.path.realpath(root)
    resolved = os.path.realpath(path)
    if resolved != base and not resolved.startswith(base + os.sep):
        raise PathConfinementError(f"{what} {path!r} resolves outside {base}")
    return resolved


def parse_allowed_dirs(properties_path: str) -> List[str]:
    """Return the validated `sonar.java.binaries` entries from the properties file."""
    try:
        with open(properties_path, "r", encoding="utf-8") as handle:
            lines = handle.read().splitlines()
    except OSError as exc:
        raise PropertiesError(f"cannot read {properties_path}: {exc}") from exc
    value = None
    for line in lines:
        if line.startswith(BINARIES_KEY + "="):
            value = line[len(BINARIES_KEY) + 1:]
    if not value:
        raise PropertiesError(f"{BINARIES_KEY} not found or empty")
    entries = [item.strip() for item in value.split(",")]
    for entry in entries:
        segments = entry.split("/")
        if not ALLOWED_DIR_RE.fullmatch(entry) or any(s in ("", ".", "..") for s in segments):
            raise PropertiesError(f"disallowed {BINARIES_KEY} entry: {entry!r}")
    if len(set(entries)) != len(entries):
        raise PropertiesError(f"duplicate {BINARIES_KEY} entries")
    return entries


def check_member(member: tarfile.TarInfo, allowed: Sequence[str]) -> None:
    """Raise MemberError unless the member is a regular file/dir inside an allowed dir."""
    name = member.name
    if not (member.isreg() or member.isdir()):
        raise MemberError(f"forbidden member type for {name!r}")
    if "\x00" in name or "\\" in name or name.startswith("/"):
        raise MemberError(f"forbidden member name {name!r}")
    if any(segment in ("", ".", "..") for segment in name.split("/")):
        raise MemberError(f"forbidden path segment in {name!r}")
    if not any(name == d or name.startswith(d + "/") for d in allowed):
        raise MemberError(f"member outside the allowlist: {name!r}")


def validate_archive(
    archive: tarfile.TarFile,
    allowed: Sequence[str],
    max_members: int = MAX_MEMBERS,
    max_total_bytes: int = MAX_TOTAL_BYTES,
) -> List[tarfile.TarInfo]:
    """Validate every member and the limits; return the member list."""
    members: List[tarfile.TarInfo] = []
    total = 0
    for member in archive:
        if len(members) >= max_members:
            raise ArchiveError(f"more than {max_members} members")
        check_member(member, allowed)
        total += member.size
        if total > max_total_bytes:
            raise ArchiveError(f"archive content exceeds {max_total_bytes} bytes")
        members.append(member)
    return members


def _is_real_dir(path: str) -> bool:
    try:
        return stat.S_ISDIR(os.lstat(path).st_mode)
    except OSError:
        return False


def _check_real_ancestors(workspace: str, relative_dir: str) -> str:
    """Return the parent dir of relative_dir; every ancestor must already be a real dir."""
    current = workspace
    for segment in relative_dir.split("/")[:-1]:
        current = os.path.join(current, segment)
        if not _is_real_dir(current):
            raise PlacementError(f"workspace ancestor is missing or not a real directory: {current}")
    return current


def place(staging: str, workspace: str, allowed: Sequence[str]) -> None:
    """Check every source and destination first, then rename each staged dir into place.

    All checks run before the first move, so an unsafe later destination cannot leave
    earlier directories already placed. os.rename (not a copy) keeps the guarantee that
    only the validated staged tree lands in the workspace; it fails if staging and the
    workspace are on different filesystems.
    """
    moves = []
    for relative_dir in allowed:
        source = os.path.join(staging, relative_dir)
        if not _is_real_dir(source):
            raise ArchiveError(f"allowed directory missing from archive: {relative_dir}")
        parent = _check_real_ancestors(workspace, relative_dir)
        destination = os.path.join(parent, os.path.basename(relative_dir))
        if os.path.lexists(destination):
            raise PlacementError(f"destination already exists: {destination}")
        moves.append((source, destination))
    for source, destination in moves:
        try:
            os.rename(source, destination)
        except OSError as exc:
            raise PlacementError(f"cannot move {source} to {destination}: {exc}") from exc


def _is_regular_file(path: str) -> bool:
    """`lstat` + S_ISREG: a link, a directory or a missing file is not one."""
    try:
        return stat.S_ISREG(os.lstat(path).st_mode)
    except OSError:
        return False


def _quote(text: str) -> str:
    """At most MAX_ECHO characters of a path, line or system message, for a message.

    The text comes from the untrusted artifact: a character that is not printable (a newline,
    an escape) is written as a backslash escape, so it cannot start a line of its own in the
    Actions log, and the workflow-command markers `::` and `##[` are broken up.
    """
    shown = "".join(
        char if char.isprintable() else char.encode("unicode_escape").decode("ascii") for char in text
    )
    # The runner also recognises `::command::` and `##[command]` in the middle of a line.
    shown = re.sub(r":(?=:)", ":\\\\", shown).replace("##[", "#\\#[")
    return shown if len(shown) <= MAX_ECHO else shown[:MAX_ECHO] + "..."


def _count_lines(path: str, error_cls=CoverageReportError) -> int:
    """Number of lines of a source file: its `\\n` bytes, plus one for an unterminated last line.

    Reads at most MAX_SOURCE_BYTES in binary; a larger or unreadable file raises `error_cls`.
    """
    try:
        with open(path, "rb") as handle:
            data = handle.read(MAX_SOURCE_BYTES + 1)
    except OSError as exc:
        raise error_cls(f"cannot read source file {_quote(path)}: {_quote(str(exc))}") from exc
    if len(data) > MAX_SOURCE_BYTES:
        raise error_cls(f"source file {_quote(path)} is larger than {MAX_SOURCE_BYTES} bytes")
    return data.count(b"\n") + (1 if data and not data.endswith(b"\n") else 0)


def _check_report_files(lcov_paths: Sequence[str], max_bytes: int, max_total_bytes: int) -> None:
    """Rule 1: every report is a readable, non-empty regular file within the limits, and the
    directory of each holds nothing but the reports given for it."""
    expected_by_dir = {}
    total = 0
    for path in lcov_paths:
        try:
            info = os.lstat(path)
        except OSError as exc:
            raise CoverageReportError(f"cannot read {_quote(path)}: {_quote(str(exc))}") from exc
        if not stat.S_ISREG(info.st_mode):
            raise CoverageReportError(f"cannot read {_quote(path)}: not a regular file")
        if info.st_size == 0:
            raise CoverageReportError(f"empty report {_quote(path)}")
        if info.st_size > max_bytes:
            raise CoverageReportError(
                f"report {_quote(path)} is {info.st_size} bytes, limit is {max_bytes}"
            )
        total += info.st_size
        if total > max_total_bytes:
            raise CoverageReportError(f"reports are {total} bytes together, limit is {max_total_bytes}")
        directory, name = os.path.split(path)
        expected_by_dir.setdefault(directory, set()).add(name)
    for directory, expected in expected_by_dir.items():
        try:
            names = os.listdir(directory)
        except OSError as exc:
            raise CoverageReportError(f"cannot read directory {_quote(directory)}: {_quote(str(exc))}") from exc
        for name in sorted(names):
            if name not in expected or not _is_regular_file(os.path.join(directory, name)):
                raise CoverageReportError(f"unexpected entry in {_quote(directory)}: {_quote(name)}")


def _check_source_path(sf_path: str, workspace: str, where: str) -> str:
    """Rule 6: the shape of an `SF:` path, then a regular, non-link file in the workspace.

    Returns the file's path in the workspace."""
    segments = sf_path.split("/")
    if (
        not any(pattern.fullmatch(sf_path) for pattern in LCOV_SOURCE_RES)
        or LCOV_TEST_PATH_RE.search(sf_path)
        or any(segment in ("", ".", "..") for segment in segments)
        or any(len(segment.encode("utf-8")) > MAX_PATH_COMPONENT_BYTES for segment in segments)
    ):
        raise CoverageReportError(f"{where}: SF path is not an allowed source path: {_quote(sf_path)}")
    current = workspace
    for segment in segments[:-1]:
        current = os.path.join(current, segment)
        if not _is_real_dir(current):
            raise CoverageReportError(
                f"{where}: SF path resolves to no file in the workspace: {_quote(sf_path)}"
            )
    target = os.path.join(current, segments[-1])
    if not _is_regular_file(target):
        raise CoverageReportError(f"{where}: SF path resolves to no file in the workspace: {_quote(sf_path)}")
    return target


def _validate_one_report(
    path: str,
    workspace: str,
    seen: Set[str],
    out: TextIO,
    max_records: int,
    max_lines: int,
    records_so_far: int,
) -> int:
    """Rules 2-6 for one report; writes the kept lines to `out`. Returns the records it holds."""
    records = 0
    has_data_line = False
    open_path: Optional[str] = None
    open_lines = 0
    open_where = ""
    number = 0
    try:
        handle = open(path, "rb")
    except OSError as exc:
        raise CoverageReportError(f"cannot read {_quote(path)}: {_quote(str(exc))}") from exc
    with handle:
        while True:
            raw = handle.readline(MAX_LCOV_LINE_BYTES + 2)
            if not raw:
                break
            number += 1
            where = f"{_quote(os.path.basename(path))} line {number}"
            if number > max_lines:
                raise CoverageReportError(f"{where}: more than {max_lines} lines")
            if b"\r" in raw:
                raise CoverageReportError(f"{where}: carriage return")
            if not raw.endswith(b"\n"):
                if len(raw) > MAX_LCOV_LINE_BYTES:
                    raise CoverageReportError(f"{where}: line is longer than {MAX_LCOV_LINE_BYTES} bytes")
                raise CoverageReportError(f"{where}: the report does not end with a newline")
            if len(raw) - 1 > MAX_LCOV_LINE_BYTES:
                raise CoverageReportError(f"{where}: line is longer than {MAX_LCOV_LINE_BYTES} bytes")
            try:
                line = raw[:-1].decode("utf-8")
            except UnicodeDecodeError as exc:
                raise CoverageReportError(f"{where}: not valid UTF-8") from exc

            if line == _LCOV_TN:
                if open_path is not None:
                    raise CoverageReportError(f"{where}: TN line inside a record")
                continue
            if line.startswith(_LCOV_SF_PREFIX):
                if open_path is not None:
                    raise CoverageReportError(f"{where}: SF line inside an open record")
                if records_so_far + records >= max_records:
                    raise CoverageReportError(f"{where}: more than {max_records} records")
                sf_path = line[len(_LCOV_SF_PREFIX):]
                target = _check_source_path(sf_path, workspace, where)
                if sf_path in seen:
                    raise CoverageReportError(f"{where}: SF path appears twice: {_quote(sf_path)}")
                seen.add(sf_path)
                open_path = sf_path
                open_where = where
                try:
                    open_lines = _count_lines(target)
                except CoverageReportError as exc:
                    raise CoverageReportError(f"{where}: {exc}") from exc
                out.write(line + "\n")
                continue
            if line == _LCOV_END:
                if open_path is None:
                    raise CoverageReportError(f"{where}: end_of_record outside a record")
                out.write(line + "\n")
                open_path = None
                records += 1
                continue

            match = _LCOV_DA_RE.fullmatch(line) or _LCOV_BRDA_RE.fullmatch(line)
            if match is not None:
                if open_path is None:
                    raise CoverageReportError(f"{where}: {_quote(line)} outside a record")
                line_number = int(match.group(1))
                if line_number < 1 or line_number > open_lines:
                    raise CoverageReportError(
                        f"{where}: line {line_number} is beyond the end of {_quote(open_path)} "
                        f"({open_lines} lines)"
                    )
                if line.startswith("DA:"):
                    has_data_line = True
                out.write(line + "\n")
                continue
            if any(pattern.fullmatch(line) for pattern in _LCOV_SKIP_RES):
                if open_path is None:
                    raise CoverageReportError(f"{where}: {_quote(line)} outside a record")
                continue
            raise CoverageReportError(f"{where}: unknown line {_quote(line)}")
    if open_path is not None:
        raise CoverageReportError(f"{open_where}: the record is not terminated before the end of the report")
    if records == 0:
        raise CoverageReportError(f"{_quote(os.path.basename(path))}: report has no records")
    if not has_data_line:
        raise CoverageReportError(f"{_quote(os.path.basename(path))}: report has no line data")
    return records


def validate_lcov(
    lcov_paths: Sequence[str],
    workspace: str,
    output_path: str,
    max_bytes: int = MAX_LCOV_BYTES,
    max_records: int = MAX_LCOV_RECORDS,
    max_lines: int = MAX_LCOV_LINES,
    max_total_bytes: int = MAX_LCOV_TOTAL_BYTES,
) -> int:
    """Check every report and write the merged canonical copy; return the record count.

    Nothing is published unless every report passed: the copy is written to a temporary file
    next to `output_path` and linked into place with os.link, which fails if `output_path`
    exists (an existing file keeps its bytes). The temporary file is removed in every case.
    """
    _check_report_files(lcov_paths, max_bytes, max_total_bytes)
    seen: Set[str] = set()
    records = 0
    try:
        descriptor, temporary = tempfile.mkstemp(
            prefix=".lcov-", dir=os.path.dirname(output_path) or "."
        )
    except OSError as exc:
        raise CoverageReportError(f"cannot write {_quote(output_path)}: {_quote(str(exc))}") from exc
    try:
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as out:
                for path in lcov_paths:
                    records += _validate_one_report(
                        path, workspace, seen, out, max_records, max_lines, records
                    )
        except OSError as exc:
            raise CoverageReportError(f"cannot read or write the reports: {_quote(str(exc))}") from exc
        try:
            os.link(temporary, output_path)
        except OSError as exc:
            raise CoverageReportError(f"cannot write {_quote(output_path)}: {_quote(str(exc))}") from exc
    finally:
        try:
            os.unlink(temporary)
        except OSError:
            pass
    return records


def extract_and_place(
    properties: str,
    archive_path: str,
    staging: str,
    workspace: str,
    max_members: int = MAX_MEMBERS,
    max_total_bytes: int = MAX_TOTAL_BYTES,
) -> None:
    if sys.version_info < MIN_PYTHON:
        raise ExtractError(f"Python {MIN_PYTHON[0]}.{MIN_PYTHON[1]}+ required")
    allowed = parse_allowed_dirs(properties)
    if os.path.lexists(staging):
        raise PlacementError(f"staging directory already exists: {staging}")
    try:
        with tarfile.open(archive_path, mode="r:") as archive:
            members = validate_archive(archive, allowed, max_members, max_total_bytes)
            os.mkdir(staging)
            archive.extractall(staging, members=members, filter="data")
    except tarfile.TarError as exc:
        raise ArchiveError(f"cannot read archive {archive_path}: {exc}") from exc
    except OSError as exc:
        raise ArchiveError(f"cannot open archive {archive_path}: {exc}") from exc
    place(staging, workspace, allowed)


def main(argv=None, env=None) -> int:
    env = os.environ if env is None else env
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--properties", required=True, help="TRUSTED sonar-project.properties")
    parser.add_argument("--archive", required=True)
    parser.add_argument(
        "--lcov", required=True, action="append", help="UNTRUSTED lcov report; one per report"
    )
    parser.add_argument("--lcov-out", required=True, help="canonical copy, must not exist")
    parser.add_argument("--staging", required=True, help="fresh directory, must not exist")
    parser.add_argument("--workspace", required=True)
    args = parser.parse_args(argv)
    try:
        temp_root = env.get(ENV_TEMP_ROOT, "")
        workspace_root = env.get(ENV_WORKSPACE_ROOT, "")
        properties = confine_path(args.properties, temp_root, "--properties")
        archive = confine_path(args.archive, temp_root, "--archive")
        staging = confine_path(args.staging, temp_root, "--staging")
        workspace = confine_path(args.workspace, workspace_root, "--workspace")
        lcov_paths = [confine_path(item, temp_root, "--lcov") for item in args.lcov]
        lcov_out = confine_path(args.lcov_out, temp_root, "--lcov-out")
        # Checked on the arguments as given: confine_path resolves a link to its target.
        for item in args.lcov:
            if not _is_regular_file(item):
                raise CoverageReportError(f"--lcov {_quote(item)} is not a regular file")
        if os.path.lexists(args.lcov_out):
            raise CoverageReportError(f"--lcov-out {_quote(args.lcov_out)} exists")
        # The report is checked first, so a bad report leaves the workspace untouched.
        source_files = validate_lcov(lcov_paths, workspace, lcov_out)
        print(f"validated client coverage report: {source_files} source files")
        extract_and_place(properties, archive, staging, workspace)
    except ExtractError as exc:
        print(f"sonar_artifact_extract: {type(exc).__name__}: {exc}", file=sys.stderr)
        return EXIT_FAILURE
    print("placed compiled classes into the workspace")
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
