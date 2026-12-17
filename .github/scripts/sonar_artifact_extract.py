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

The JaCoCo report (jacoco.xml) is untrusted data as well. It is parsed with the standard
library only, after its prolog was matched against the exact prolog JaCoCo writes, so the
parser never sees a DOCTYPE (an entity reference inside the root is an expat error unless it
is one of the five predefined ones). Every element, its parent and its attributes are
checked against a fixed shape, every named source file must be a regular, non-link file of the
trusted workspace, and only the groups, packages, source files and lines the scanner needs are
written to the canonical copy. It is checked after the compiled classes are placed, because
the generated `Q*.java` sources exist only in the artifact's own `target/` directories.

Every CLI path is canonicalised and confined before use: --properties, --archive,
--staging, --lcov, --node-service-lcov, --lcov-out, --jacoco and --jacoco-out must resolve
inside $RUNNER_TEMP, --workspace inside $GITHUB_WORKSPACE.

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

Limits of the JaCoCo check: it proves shape and bounds, and that every named source file is a
regular, non-link file in the trusted workspace at the moment of the check. For files under
`src/main/java` that is the analysed commit's checkout; the generated `Q*.java` files come
from the artifact's own `target/` directories, placed just before, so their presence proves
nothing about the commit. It does not prove the hit counts. Memory is bounded by the file
limit (MAX_JACOCO_BYTES) and not by a per-token limit: expat reads one start tag whole before
the attribute limits are applied.
"""

import argparse
import os
import re
import stat
import sys
import tarfile
import tempfile
from typing import Callable, Dict, List, Optional, Sequence, Set, TextIO
from xml.parsers import expat
from xml.sax.saxutils import quoteattr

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

# Allowed `SF:` paths of a report filed as client (`--lcov`): the client packages and the SDK
# bundle's scripts and sources. Each pattern must match the whole path.
LCOV_SOURCE_RES = (
    re.compile(r"client/packages/[A-Za-z0-9._-]+/src/[A-Za-z0-9._@/-]+\.(?:js|jsx|ts|tsx)"),
    re.compile(r"client/packages/lowcoder-sdk-webpack-bundle/(?:scripts|src)/[A-Za-z0-9._@/-]+\.(?:js|cjs)"),
)
# Allowed `SF:` paths of a report filed as node-service (`--node-service-lcov`): the service's
# TypeScript sources; declaration files (`*.d.ts`) are refused, node-service's jest config
# excludes them from coverage. Each pattern must match the whole path.
NODE_SERVICE_SOURCE_RES = (
    re.compile(r"server/node-service/src/[A-Za-z0-9._@/-]+(?<!\.d)\.ts"),
)
# The test patterns of `sonar.exclusions` (sonar-project.properties), hard-coded: Sonar does not
# analyse these files, so they must not supply the line data a report needs.
LCOV_TEST_PATH_RE = re.compile(
    r"(?:^|/)(?:__tests__|__mocks__)/|/src/test/|\.(?:test\.(?:ts|tsx|js|cjs|mjs|helpers\.(?:ts|tsx))|spec\.(?:ts|tsx))$"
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

# JaCoCo report limits, with headroom over the real aggregate report (3,635,336 bytes, 65,066
# elements, depth 6, at most 5 attributes, longest value 409 characters; per line at most
# mi 30, ci 48, mb 4, cb 35).
MAX_JACOCO_BYTES = 64 * 1024 ** 2
MAX_JACOCO_ELEMENTS = 1_000_000
MAX_JACOCO_DEPTH = 8
MAX_JACOCO_ATTRS = 8
MAX_JACOCO_VALUE = 4096
MAX_LINE_INSTRUCTIONS = 1_000_000
MAX_LINE_BRANCHES = 10_000
JACOCO_CHUNK_BYTES = 64 * 1024
JACOCO_PROLOG_BYTES = 1024
JACOCO_TARGET_SUFFIX = "/target"
# The exact prolog JaCoCo writes: the declaration, then the DOCTYPE with its public identifier.
JACOCO_DECLARATION = b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
JACOCO_DOCTYPE = b'<!DOCTYPE report PUBLIC "-//JACOCO//DTD Report 1.1//EN" "report.dtd">'
_XML_SPACE = b" \t\r\n"
# Every element the report may hold, with the parents each may have (None: the document root).
JACOCO_PARENTS = {
    "report": (None,),
    "sessioninfo": ("report",),
    "group": ("report",),
    "package": ("group",),
    "class": ("package",),
    "sourcefile": ("package",),
    "method": ("class",),
    "line": ("sourcefile",),
    "counter": ("report", "group", "package", "class", "method", "sourcefile"),
}
JACOCO_TAGS = frozenset(JACOCO_PARENTS)
_JACOCO_PACKAGE_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*(?:/[A-Za-z_$][A-Za-z0-9_$]*)*")
_JACOCO_SOURCEFILE_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*\.java")
_JACOCO_LINE_ATTRS = ("nr", "mi", "ci", "mb", "cb")
_JACOCO_NUMBER_RE = re.compile(r"[0-9]{1,9}")
_JACOCO_XML_WHITESPACE = " \t\r\n"
_JACOCO_GENERATED_DIR = "target/generated-sources"
_JACOCO_JAVA_DIR = "src/main/java"
JACOCO_OUTPUT_NAME = "lowcoder"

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


class JacocoReportError(ExtractError):
    """Every refusal about the JaCoCo coverage report."""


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
    # Only the part that can be shown is escaped: the text may be as long as the report.
    shown = "".join(
        char if char.isprintable() else char.encode("unicode_escape").decode("ascii")
        for char in text[: MAX_ECHO + 1]
    )
    # The runner also recognises `::command::` and `##[command]` in the middle of a line.
    shown = re.sub(r":(?=:)", ":\\\\", shown).replace("##[", "#\\#[")
    return shown if len(shown) <= MAX_ECHO and len(text) <= MAX_ECHO else shown[:MAX_ECHO] + "..."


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


def _check_source_path(sf_path: str, workspace: str, where: str, patterns: Sequence["re.Pattern"]) -> str:
    """Rule 6: the shape of an `SF:` path (one of `patterns`), then a regular, non-link file in
    the workspace.

    Returns the file's path in the workspace."""
    segments = sf_path.split("/")
    if (
        not any(pattern.fullmatch(sf_path) for pattern in patterns)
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
    patterns: Sequence["re.Pattern"],
) -> int:
    """Rules 2-6 for one report, its `SF:` paths matched against `patterns`; writes the kept
    lines to `out`. Returns the records it holds."""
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
                target = _check_source_path(sf_path, workspace, where, patterns)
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


def _publish_exclusive(
    output_path: str,
    prefix: str,
    write: Callable[[TextIO], None],
    error_cls,
    failure: str,
) -> None:
    """Write through `write` into a temporary file next to `output_path`, then link it into place.

    Nothing is published unless `write` finished: os.link fails if `output_path` exists, so an
    existing file keeps its bytes. The temporary file is removed in every case. An OSError from
    `write` (a read or a write) is raised as `error_cls` with `failure` in front of it.
    """
    try:
        descriptor, temporary = tempfile.mkstemp(prefix=prefix, dir=os.path.dirname(output_path) or ".")
    except OSError as exc:
        raise error_cls(f"cannot write {_quote(output_path)}: {_quote(str(exc))}") from exc
    try:
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as out:
                write(out)
        except OSError as exc:
            raise error_cls(f"{failure}: {_quote(str(exc))}") from exc
        try:
            os.link(temporary, output_path)
        except OSError as exc:
            raise error_cls(f"cannot write {_quote(output_path)}: {_quote(str(exc))}") from exc
    finally:
        try:
            os.unlink(temporary)
        except OSError:
            pass


def validate_lcov(
    lcov_paths: Sequence[str],
    workspace: str,
    output_path: str,
    max_bytes: int = MAX_LCOV_BYTES,
    max_records: int = MAX_LCOV_RECORDS,
    max_lines: int = MAX_LCOV_LINES,
    max_total_bytes: int = MAX_LCOV_TOTAL_BYTES,
    *,
    node_service_paths: Sequence[str] = (),
) -> int:
    """Check every report and write the merged canonical copy; return the record count.

    `lcov_paths` are client reports (LCOV_SOURCE_RES), `node_service_paths` node-service reports
    (NODE_SERVICE_SOURCE_RES), validated after the client ones. The size totals, the directory
    rule, the record limit and the duplicate-`SF:` check span all reports.

    Nothing is published unless every report passed: the copy is written to a temporary file
    next to `output_path` and linked into place with os.link, which fails if `output_path`
    exists (an existing file keeps its bytes). The temporary file is removed in every case.
    """
    _check_report_files([*lcov_paths, *node_service_paths], max_bytes, max_total_bytes)
    seen: Set[str] = set()
    counts = [0]

    def write(out: TextIO) -> None:
        for paths, patterns in (
            (lcov_paths, LCOV_SOURCE_RES),
            (node_service_paths, NODE_SERVICE_SOURCE_RES),
        ):
            for path in paths:
                counts[0] += _validate_one_report(
                    path, workspace, seen, out, max_records, max_lines, counts[0], patterns
                )

    _publish_exclusive(output_path, ".lcov-", write, CoverageReportError, "cannot read or write the reports")
    return counts[0]


def _skip_xml_space(data: bytes, position: int) -> int:
    while position < len(data) and data[position] in _XML_SPACE:
        position += 1
    return position


def _jacoco_prolog_length(head: bytes) -> int:
    """Length of the accepted prolog in `head`, which must end at `<report`; else JacocoReportError.

    Only the exact declaration and DOCTYPE JaCoCo writes are accepted, each optional and
    directly one after the other, then optional whitespace; the whole prolog must fit in
    JACOCO_PROLOG_BYTES. A byte-order mark, another encoding, an internal subset, another
    external identifier, an entity declaration or a processing instruction stops the match.
    """
    position = 0
    if head.startswith(JACOCO_DECLARATION):
        position = len(JACOCO_DECLARATION)
    if head.startswith(JACOCO_DOCTYPE, position):
        position += len(JACOCO_DOCTYPE)
    position = _skip_xml_space(head, position)
    if not head.startswith(b"<report", position) or head[position + 7:position + 8] not in (
        b" ", b">", b"/", b"\t", b"\r", b"\n"
    ):
        raise JacocoReportError("the report does not start with the JaCoCo prolog and a <report> element")
    return position


class _JacocoChecker:
    """The expat handlers of one report: checks every element and streams the canonical copy."""

    def __init__(self, workspace, modules, out, limits):
        self.workspace = workspace
        self.modules = modules
        self.out = out
        self.limits = limits
        self.stack: List[str] = []
        self.elements = 0
        self.groups: Set[str] = set()
        self.sourcefiles: Set[tuple] = set()
        self.group_name = ""
        self.package_name = ""
        self.source_path = ""
        self.source_name = ""
        self.source_from_java = False
        self.source_lines: Optional[int] = None
        self.line_numbers: Set[int] = set()
        self.source_file_count = 0
        self.java_line_count = 0

    def refuse(self, message: str):
        raise JacocoReportError(message)

    def start(self, tag: str, attrs: Dict[str, str]) -> None:
        limits = self.limits
        self.elements += 1
        if self.elements > limits["max_elements"]:
            self.refuse(f"more than {limits['max_elements']} elements")
        if len(self.stack) + 1 > limits["max_depth"]:
            self.refuse(f"elements nested deeper than {limits['max_depth']}")
        if len(attrs) > limits["max_attrs"]:
            self.refuse(f"<{_quote(tag)}> has more than {limits['max_attrs']} attributes")
        for key, value in attrs.items():
            if ":" in key or key.startswith("xmlns"):
                self.refuse(f"namespace declaration or prefixed attribute {_quote(key)}")
            if len(value) > limits["max_value"]:
                self.refuse(f"attribute {_quote(key)} is longer than {limits['max_value']} characters")
        if tag not in JACOCO_PARENTS:
            self.refuse(f"unknown element <{_quote(tag)}>")
        parent = self.stack[-1] if self.stack else None
        if parent not in JACOCO_PARENTS[tag]:
            self.refuse(f"<{tag}> is not allowed inside <{parent}>" if parent else f"<{tag}> is not the root")
        self.stack.append(tag)
        handler = getattr(self, "start_" + tag, None)
        if handler is not None:
            handler(attrs)

    def end(self, tag: str) -> None:
        self.stack.pop()
        if tag == "report":
            self.out.write("</report>\n")
        elif tag in ("group", "package", "sourcefile"):
            self.out.write(f"</{tag}>\n")

    def start_report(self, attrs):
        self.out.write('<?xml version="1.0" encoding="UTF-8"?>\n')
        self.out.write(f"<report name={quoteattr(JACOCO_OUTPUT_NAME)}>\n")

    def start_group(self, attrs):
        name = attrs.get("name", "")
        if name not in self.modules:
            self.refuse(f"group is not the module of a sonar.java.binaries directory: {_quote(name)}")
        if name in self.groups:
            self.refuse(f"group appears twice: {_quote(name)}")
        self.groups.add(name)
        self.group_name = name
        self.out.write(f"<group name={quoteattr(name)}>\n")

    def start_package(self, attrs):
        name = attrs.get("name", "")
        if not _JACOCO_PACKAGE_RE.fullmatch(name):
            self.refuse(f"not a package name: {_quote(name)}")
        self.package_name = name
        self.out.write(f"<package name={quoteattr(name)}>\n")

    def start_sourcefile(self, attrs):
        name = attrs.get("name", "")
        if not _JACOCO_SOURCEFILE_RE.fullmatch(name):
            self.refuse(f"not a Java source file name: {_quote(name)}")
        key = (self.group_name, self.package_name, name)
        if key in self.sourcefiles:
            self.refuse(f"source file appears twice: {_quote(self.package_name + '/' + name)}")
        self.sourcefiles.add(key)
        module = self.modules[self.group_name]
        candidates = [(f"{module}/{_JACOCO_JAVA_DIR}/{self.package_name}/{name}", True)]
        if name.startswith("Q"):
            candidates.append((f"{module}/{_JACOCO_GENERATED_DIR}/{self.package_name}/{name}", False))
        for relative, _ in candidates:
            if LCOV_TEST_PATH_RE.search(relative):
                self.refuse(f"source file is excluded from the analysis: {_quote(relative)}")
        for relative, from_java in candidates:
            path = self._regular_file(relative)
            if path is not None:
                self.source_path, self.source_from_java = path, from_java
                break
        else:
            self.refuse(f"source file resolves to no file in the workspace: {_quote(candidates[0][0])}")
        self.source_name = f"{self.package_name}/{name}"
        self.source_lines = None
        self.line_numbers = set()
        self.source_file_count += 1
        self.out.write(f"<sourcefile name={quoteattr(name)}>\n")

    def _regular_file(self, relative: str) -> Optional[str]:
        segments = relative.split("/")
        current = self.workspace
        for segment in segments[:-1]:
            current = os.path.join(current, segment)
            if not _is_real_dir(current):
                return None
        target = os.path.join(current, segments[-1])
        return target if _is_regular_file(target) else None

    def start_line(self, attrs):
        limits = self.limits
        if sorted(attrs) != sorted(_JACOCO_LINE_ATTRS):
            self.refuse(f"<line> must have exactly the attributes {', '.join(_JACOCO_LINE_ATTRS)}")
        numbers = {}
        for key in _JACOCO_LINE_ATTRS:
            if not _JACOCO_NUMBER_RE.fullmatch(attrs[key]):
                self.refuse(f"<line> {key} is not 1 to 9 ASCII digits: {_quote(attrs[key])}")
            numbers[key] = int(attrs[key])
        if numbers["mi"] > limits["max_line_instructions"] or numbers["ci"] > limits["max_line_instructions"]:
            self.refuse(f"<line> has more than {limits['max_line_instructions']} instructions")
        if numbers["mb"] > limits["max_line_branches"] or numbers["cb"] > limits["max_line_branches"]:
            self.refuse(f"<line> has more than {limits['max_line_branches']} branches")
        if self.source_lines is None:
            self.source_lines = _count_lines(self.source_path, JacocoReportError)
        if numbers["nr"] < 1 or numbers["nr"] > self.source_lines:
            self.refuse(
                f"line {numbers['nr']} is beyond the end of {_quote(self.source_name)} ({self.source_lines} lines)"
            )
        if numbers["nr"] in self.line_numbers:
            self.refuse(f"line {numbers['nr']} appears twice in one source file")
        self.line_numbers.add(numbers["nr"])
        if self.source_from_java:
            self.java_line_count += 1
        self.out.write(
            "<line " + " ".join(f'{key}="{numbers[key]}"' for key in _JACOCO_LINE_ATTRS) + "/>\n"
        )

    def text(self, data: str) -> None:
        if data.strip(_JACOCO_XML_WHITESPACE):
            self.refuse(f"text inside the report: {_quote(data)}")

    def forbidden(self, *args) -> None:
        self.refuse("processing instruction or comment inside the report")


def _jacoco_modules(allowed_dirs: Sequence[str]) -> Dict[str, str]:
    """Module name (the folder above `target`) to module directory, for every allowed `target`."""
    modules: Dict[str, str] = {}
    for entry in allowed_dirs:
        if not entry.endswith(JACOCO_TARGET_SUFFIX):
            raise JacocoReportError(f"not a target directory: {_quote(entry)}")
        module = entry[: -len(JACOCO_TARGET_SUFFIX)]
        name = module.rsplit("/", 1)[-1]
        if name in modules:
            raise JacocoReportError(f"two sonar.java.binaries modules are called {_quote(name)}")
        modules[name] = module
    return modules


def validate_jacoco(
    report: str,
    workspace: str,
    allowed_dirs: Sequence[str],
    output_path: str,
    *,
    max_bytes: int = MAX_JACOCO_BYTES,
    max_elements: int = MAX_JACOCO_ELEMENTS,
    max_depth: int = MAX_JACOCO_DEPTH,
    max_attrs: int = MAX_JACOCO_ATTRS,
    max_value: int = MAX_JACOCO_VALUE,
    max_line_instructions: int = MAX_LINE_INSTRUCTIONS,
    max_line_branches: int = MAX_LINE_BRANCHES,
) -> int:
    """Check the JaCoCo report and write the canonical copy; return the number of source files.

    The report is untrusted: only its shape is accepted (rules in the module docstring and P5),
    every named source must be a regular, non-link file of the workspace, and the copy holds only
    group, package, sourcefile and line elements under a fixed report name. Published only when
    the whole report passed, like validate_lcov.
    """
    try:
        info = os.lstat(report)
    except OSError as exc:
        raise JacocoReportError(f"cannot read {_quote(report)}: {_quote(str(exc))}") from exc
    if not stat.S_ISREG(info.st_mode):
        raise JacocoReportError(f"cannot read {_quote(report)}: not a regular file")
    if info.st_size == 0:
        raise JacocoReportError(f"empty report {_quote(report)}")
    if info.st_size > max_bytes:
        raise JacocoReportError(f"report {_quote(report)} is {info.st_size} bytes, limit is {max_bytes}")
    modules = _jacoco_modules(allowed_dirs)
    limits = {
        "max_elements": max_elements,
        "max_depth": max_depth,
        "max_attrs": max_attrs,
        "max_value": max_value,
        "max_line_instructions": max_line_instructions,
        "max_line_branches": max_line_branches,
    }
    counted = [0]

    def write(out: TextIO) -> None:
        checker = _JacocoChecker(workspace, modules, out, limits)
        parser = expat.ParserCreate(encoding="UTF-8")
        parser.StartElementHandler = checker.start
        parser.EndElementHandler = checker.end
        parser.CharacterDataHandler = checker.text
        parser.ProcessingInstructionHandler = checker.forbidden
        parser.CommentHandler = checker.forbidden
        with open(report, "rb") as handle:
            head = handle.read(JACOCO_PROLOG_BYTES)
            start = _jacoco_prolog_length(head)
            chunk = head[start:]
            try:
                while chunk:
                    parser.Parse(chunk, False)
                    chunk = handle.read(JACOCO_CHUNK_BYTES)
                parser.Parse(b"", True)
            except expat.ExpatError as exc:
                raise JacocoReportError(f"not well-formed XML: {_quote(str(exc))}") from exc
        if checker.java_line_count == 0:
            raise JacocoReportError("report has no line data")
        counted[0] = checker.source_file_count

    _publish_exclusive(output_path, ".jacoco-", write, JacocoReportError, "cannot read or write the report")
    return counted[0]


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
    parser.add_argument("--archive", help="build artifact tarball; with --jacoco and --jacoco-out, or none of them")
    parser.add_argument("--lcov", action="append", default=[], help="UNTRUSTED client lcov report; one per report")
    parser.add_argument(
        "--node-service-lcov", action="append", default=[], help="UNTRUSTED node-service lcov report"
    )
    parser.add_argument("--lcov-out", help="canonical copy of the lcov reports, must not exist; given with them")
    parser.add_argument("--jacoco", help="UNTRUSTED JaCoCo XML report")
    parser.add_argument("--jacoco-out", help="canonical copy, must not exist")
    parser.add_argument("--staging", required=True, help="fresh directory, must not exist")
    parser.add_argument("--workspace", required=True)
    args = parser.parse_args(argv)
    # Each group of inputs is all or nothing, and at least one group is given: a scan that covers
    # only some areas passes only their inputs (sonar_changed_areas.py builds these arguments).
    java_flags = [args.archive, args.jacoco, args.jacoco_out]
    with_java = any(flag is not None for flag in java_flags)
    if with_java and not all(flag is not None for flag in java_flags):
        parser.error("--archive, --jacoco and --jacoco-out are given together or not at all")
    with_lcov = bool(args.lcov or args.node_service_lcov)
    if with_lcov != (args.lcov_out is not None):
        parser.error("--lcov-out is given exactly when --lcov or --node-service-lcov is")
    if not (with_java or with_lcov):
        parser.error("nothing to validate: give the Java inputs, lcov reports, or both")
    try:
        temp_root = env.get(ENV_TEMP_ROOT, "")
        workspace_root = env.get(ENV_WORKSPACE_ROOT, "")
        properties = confine_path(args.properties, temp_root, "--properties")
        staging = confine_path(args.staging, temp_root, "--staging")
        workspace = confine_path(args.workspace, workspace_root, "--workspace")
        lcov_paths = [confine_path(item, temp_root, "--lcov") for item in args.lcov]
        node_service_paths = [
            confine_path(item, temp_root, "--node-service-lcov") for item in args.node_service_lcov
        ]
        lcov_out = confine_path(args.lcov_out, temp_root, "--lcov-out") if with_lcov else None
        if with_java:
            archive = confine_path(args.archive, temp_root, "--archive")
            jacoco = confine_path(args.jacoco, temp_root, "--jacoco")
            jacoco_out = confine_path(args.jacoco_out, temp_root, "--jacoco-out")
        # Checked on the arguments as given: confine_path resolves a link to its target.
        for item in args.lcov:
            if not _is_regular_file(item):
                raise CoverageReportError(f"--lcov {_quote(item)} is not a regular file")
        for item in args.node_service_lcov:
            if not _is_regular_file(item):
                raise CoverageReportError(f"--node-service-lcov {_quote(item)} is not a regular file")
        if with_lcov and os.path.lexists(args.lcov_out):
            raise CoverageReportError(f"--lcov-out {_quote(args.lcov_out)} exists")
        if with_java:
            if not _is_regular_file(args.jacoco):
                raise JacocoReportError(f"--jacoco {_quote(args.jacoco)} is not a regular file")
            if os.path.lexists(args.jacoco_out):
                raise JacocoReportError(f"--jacoco-out {_quote(args.jacoco_out)} exists")
        # The lcov reports are checked first, so a bad report leaves the workspace untouched.
        if with_lcov:
            source_files = validate_lcov(lcov_paths, workspace, lcov_out, node_service_paths=node_service_paths)
            print(f"validated lcov coverage report: {source_files} source files")
        if with_java:
            extract_and_place(properties, archive, staging, workspace)
            print("placed compiled classes into the workspace")
            # After the placement: the generated Q*.java sources exist only in the artifact's target/.
            jacoco_files = validate_jacoco(jacoco, workspace, parse_allowed_dirs(properties), jacoco_out)
            print(f"validated JaCoCo report: {jacoco_files} source files")
    except ExtractError as exc:
        print(f"sonar_artifact_extract: {type(exc).__name__}: {exc}", file=sys.stderr)
        return EXIT_FAILURE
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
