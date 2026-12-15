#!/usr/bin/env python3
"""Decide which analysed areas a Sonar run covers and which inputs the trusted scan requires.

Runs in BOTH halves of the SonarCloud pipeline: in the untrusted build only to skip
work, and in the trusted scan job (trusted copy from the default branch) to decide
what is required. The decision never reads the build artifact or its metadata: the
areas come only from the git diff of the checked-out commits (or from the event kind
for pushes), so a forged artifact cannot narrow or widen what the scan requires.

Limits: the path map is coarse (three areas plus "all"); a dependency edge the map
does not know is not followed (only the root Node files, package.json, lockfiles and
node_modules/, .yarnrc.yml, are mapped, to both Node areas); the git diff runs on the
checked-out data with the trusted .git config and only lists names, with a bounded
output (at most MAX_CHANGED_PATHS names of at most MAX_PATH_BYTES bytes) and an overall
deadline. A missing base, several merge bases, a failed diff, too many paths or an
over-long path widen to every area. The trusted empty JaCoCo report is written when
the Java area is not covered, because the scanner would otherwise import a report found
at its default paths in the PR workspace.

Subcommands:
  areas  --mode {pr,push} [--base SHA] [--head SHA]
         stdout: areas, java, client, node_service (`key=value` lines).
  inputs --areas LIST
         requires $RUNNER_TEMP/<inputs of every listed area> as regular files;
         stdout: extract_args, scanner_args. Exit code is non-zero with a specific
         message on any failure.
"""

import argparse
import contextlib
import os
import re
import stat
import subprocess
import sys
import threading
from typing import List, Mapping, Optional, Sequence, Tuple

AREA_JAVA = "java"
AREA_CLIENT = "client"
AREA_NODE_SERVICE = "node-service"
ALL_AREAS = (AREA_JAVA, AREA_CLIENT, AREA_NODE_SERVICE)

AREA_PREFIXES = (
    ("server/api-service/", AREA_JAVA),
    ("client/", AREA_CLIENT),
    ("server/node-service/", AREA_NODE_SERVICE),
)
ALL_AREAS_PATHS = frozenset(
    {
        "sonar-project.properties",
        ".github/workflows/sonarcloud-build.yml",
        ".github/workflows/sonarcloud.yml",
    }
)
ALL_AREAS_PREFIXES = (".github/scripts/",)
# A .gitattributes at any depth (for example working-tree-encoding) can change the
# checked-out bytes without changing blob ids, so it may affect every area.
ALL_AREAS_ANY_DIR_FILE = ".gitattributes"

# client/ and server/node-service/ both use `nodeLinker: node-modules`, so Node's module
# resolution can fall back to the repository-root node_modules/ (tracked in git) and the
# root package.json; a change there may affect both areas. Exact root names only:
# "client/package.json" still belongs to the client area alone.
# `.yarnrc.yml` is found by Yarn in parent directories, so the root one applies to both.
ROOT_NODE_PATHS = frozenset({"package.json", "package-lock.json", "yarn.lock", ".yarnrc.yml"})
ROOT_NODE_PREFIXES = ("node_modules/",)
ROOT_NODE_AREAS = (AREA_CLIENT, AREA_NODE_SERVICE)

# Parent-directory configuration read by the tools of one area:
# - server/api-service/lombok.config has no `config.stopBubbling`, so Lombok also reads
#   the parent lombok.config files (server/ and the repository root);
# - Maven looks for `.mvn/` (jvm.config, maven.config, extensions.xml) above the project;
# - Yarn finds `.yarnrc.yml` in parent directories, so server/.yarnrc.yml reaches
#   node-service (the root one is in ROOT_NODE_PATHS).
EXTRA_PATH_AREAS = {
    "lombok.config": (AREA_JAVA,),
    "server/lombok.config": (AREA_JAVA,),
    "server/.yarnrc.yml": (AREA_NODE_SERVICE,),
}
EXTRA_PREFIX_AREAS = (
    (".mvn/", (AREA_JAVA,)),
    ("server/.mvn/", (AREA_JAVA,)),
)

# More changed paths than this means every area; same limit as GitHub's pull request files API.
MAX_CHANGED_PATHS = 3000

MODE_PR = "pr"
MODE_PUSH = "push"

SHA_RE = re.compile(r"^[0-9a-f]{40}$")

GIT_TIMEOUT_SECONDS = 120
ENV_TEMP_ROOT = "RUNNER_TEMP"
DIFF_CHUNK_BYTES = 64 * 1024
MAX_PATH_BYTES = 4096
MERGE_BASE_READ_BYTES = 4096
GIT_MERGE_BASE_ARGS = ("merge-base", "--all")

REQUIRED_INPUTS = {
    AREA_JAVA: ("sonar-artifact/sonar-binaries.tar", "sonar-artifact/jacoco.xml"),
    AREA_CLIENT: (
        "sonar-client-artifact/lcov.info",
        "sonar-client-artifact/comps-lcov.info",
        "sonar-client-artifact/sdk-lcov.info",
    ),
    AREA_NODE_SERVICE: ("sonar-node-service-artifact/lcov.info",),
}
JACOCO_OUT = "sonar-jacoco.xml"
LCOV_OUT = "sonar-coverage-lcov.info"
# The extract flag that files each area's lcov reports: the validator checks a report against
# the source allowlist of the flag it came in on, so a report is never passed under the other
# area's flag.
LCOV_FLAGS = {AREA_CLIENT: "--lcov", AREA_NODE_SERVICE: "--node-service-lcov"}
NO_BINARIES_DIR = "sonar-no-java-binaries"
NO_JAVA_JACOCO = "sonar-no-java-area-jacoco.xml"
NO_JAVA_JACOCO_CONTENT = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<!DOCTYPE report PUBLIC "-//JACOCO//DTD Report 1.1//EN" "report.dtd">'
    '<report name="no-java-area"></report>'
)

EXIT_OK = 0
EXIT_FAILURE = 1


class AreasError(Exception):
    """Base class: the analysed areas or their inputs could not be determined safely."""


class InvalidValueError(AreasError):
    """A value failed its format check (SHA, base ref, mode, area list, temp root)."""


class GitDiffError(AreasError):
    """The git merge-base or diff command failed, timed out or printed garbage."""


class AmbiguousBaseError(GitDiffError):
    """The head and the base have several merge bases (criss-cross history)."""


class TooManyPathsError(GitDiffError):
    """The diff lists more than MAX_CHANGED_PATHS names."""


class MissingInputError(AreasError):
    """A required input of a covered area is missing or is not a regular file."""


def _require(value: str, pattern: "re.Pattern[str]", what: str) -> str:
    # fullmatch, not match: `$` would also accept a trailing newline.
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise InvalidValueError(f"invalid {what}: {value!r}")
    return value


def areas_for_paths(paths: Sequence[str]) -> Tuple[str, ...]:
    """Map changed paths to areas, in ALL_AREAS order (possibly empty)."""
    if len(paths) > MAX_CHANGED_PATHS:
        return ALL_AREAS
    found = set()
    for path in paths:
        if (
            path in ALL_AREAS_PATHS
            or path.startswith(ALL_AREAS_PREFIXES)
            or path == ALL_AREAS_ANY_DIR_FILE
            or path.endswith("/" + ALL_AREAS_ANY_DIR_FILE)
        ):
            return ALL_AREAS
        if path in ROOT_NODE_PATHS or path.startswith(ROOT_NODE_PREFIXES):
            found.update(ROOT_NODE_AREAS)
            continue
        if path in EXTRA_PATH_AREAS:
            found.update(EXTRA_PATH_AREAS[path])
            continue
        extra = next((areas for prefix, areas in EXTRA_PREFIX_AREAS if path.startswith(prefix)), None)
        if extra is not None:
            found.update(extra)
            continue
        for prefix, area in AREA_PREFIXES:
            if path.startswith(prefix):
                found.add(area)
                break
    return tuple(area for area in ALL_AREAS if area in found)


@contextlib.contextmanager
def _git_child(popen, argv: List[str], cwd: Optional[str], what: str):
    """Start a git child with a piped stdout, enforce the deadline, always kill and reap it.

    Yields the process. When the body finishes normally the exit code is checked here;
    stderr is discarded, so no diagnostics are kept.
    """
    try:
        proc = popen(argv, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, cwd=cwd)
    except OSError as exc:
        raise GitDiffError(f"git {what} failed to start: {exc}") from exc
    timed_out = threading.Event()

    def on_deadline() -> None:
        timed_out.set()
        try:
            proc.kill()
        except OSError:
            pass

    timer = threading.Timer(GIT_TIMEOUT_SECONDS, on_deadline)
    timer.daemon = True
    try:
        timer.start()
        yield proc
        returncode = proc.wait()
        if timed_out.is_set():
            raise GitDiffError(f"git {what} exceeded {GIT_TIMEOUT_SECONDS} seconds")
        if returncode != 0:
            raise GitDiffError(f"git {what} exited {returncode}")
    except OSError as exc:
        raise GitDiffError(f"git {what} output could not be read: {exc}") from exc
    finally:
        timer.cancel()
        try:
            proc.kill()
        except OSError:
            pass
        proc.wait()
        try:
            proc.stdout.close()
        except OSError:
            pass


def _merge_base(popen, base: str, head: str, cwd: Optional[str]) -> str:
    """Return the single merge base of `base` and `head`; several or none is an error."""
    data = b""
    with _git_child(popen, ["git", *GIT_MERGE_BASE_ARGS, base, head], cwd, "merge-base") as proc:
        while len(data) <= MERGE_BASE_READ_BYTES:
            chunk = proc.stdout.read(MERGE_BASE_READ_BYTES + 1 - len(data))
            if not chunk:
                break
            data += chunk
        if len(data) > MERGE_BASE_READ_BYTES:
            raise AmbiguousBaseError(f"more than {MERGE_BASE_READ_BYTES} bytes of merge bases")
    lines = [line.strip() for line in data.decode("ascii", "replace").split("\n") if line.strip()]
    for line in lines:
        if not SHA_RE.fullmatch(line):
            raise GitDiffError(f"git merge-base printed a non-SHA: {line!r}")
    if not lines:
        raise GitDiffError("git merge-base printed no merge base")
    if len(lines) > 1:
        raise AmbiguousBaseError(f"{len(lines)} merge bases")
    return lines[0]


def _read_diff_names(popen, argv: List[str], cwd: Optional[str]) -> List[str]:
    """Run the diff and collect its NUL-terminated names, bounded in count and size.

    Under `-z` every record ends with NUL, so an empty record or an unterminated tail is
    a framing error. Names are decoded with surrogateescape, so a non-UTF-8 name never
    raises. Reading stops as soon as more than MAX_CHANGED_PATHS names were seen.
    """
    names: List[str] = []
    with _git_child(popen, argv, cwd, "diff") as proc:
        tail = b""
        while True:
            chunk = proc.stdout.read(DIFF_CHUNK_BYTES)
            if not chunk:
                break
            start = 0
            while True:
                end = chunk.find(b"\0", start)
                if end < 0:
                    break
                record = tail + chunk[start:end]
                tail = b""
                start = end + 1
                if len(record) > MAX_PATH_BYTES:
                    raise GitDiffError(f"a changed path longer than {MAX_PATH_BYTES} bytes")
                if not record:
                    raise GitDiffError("an empty record in the diff output")
                names.append(record.decode("utf-8", "surrogateescape"))
                if len(names) > MAX_CHANGED_PATHS:
                    raise TooManyPathsError(f"more than {MAX_CHANGED_PATHS} changed paths")
            tail += chunk[start:]
            if len(tail) > MAX_PATH_BYTES:
                raise GitDiffError(f"a changed path longer than {MAX_PATH_BYTES} bytes")
        if tail:
            raise GitDiffError("an unterminated record at the end of the diff output")
    return names


def changed_paths(base: str, head: str, cwd: Optional[str] = None, popen=subprocess.Popen) -> List[str]:
    """List the paths changed on `head` since its single merge base with `base` (names only)."""
    _require(head, SHA_RE, "head SHA")
    _require(base, SHA_RE, "base SHA")
    merge_base = _merge_base(popen, base, head, cwd)
    return _read_diff_names(
        popen,
        ["git", "-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", "-z", merge_base, head],
        cwd,
    )


def derive_areas(
    mode: str,
    base: str = "",
    head: str = "",
    cwd: Optional[str] = None,
    popen=subprocess.Popen,
) -> Tuple[Tuple[str, ...], str]:
    """Return (areas, reason). A missing base or a failed diff widens; a bad value raises.

    `base` is a full SHA or "" (no trusted base: every area, git is never run).
    """
    if mode == MODE_PUSH:
        return ALL_AREAS, "push: every area"
    if mode != MODE_PR:
        raise InvalidValueError(f"invalid mode: {mode!r}")
    _require(head, SHA_RE, "head SHA")
    if base == "":
        return ALL_AREAS, "no trusted base, every area"
    try:
        paths = changed_paths(base, head, cwd, popen)
    except TooManyPathsError:
        return ALL_AREAS, f"more than {MAX_CHANGED_PATHS} changed paths, every area"
    except AmbiguousBaseError as exc:
        return ALL_AREAS, f"{exc}, every area"
    except GitDiffError as exc:
        return ALL_AREAS, f"diff failed, every area: {exc}"
    return areas_for_paths(paths), f"{len(paths)} changed paths"


def parse_areas(text: str) -> Tuple[str, ...]:
    """Parse a comma-separated area list; result is in ALL_AREAS order."""
    if not isinstance(text, str):
        raise InvalidValueError(f"invalid areas: {text!r}")
    if text == "":
        return ()
    items = text.split(",")
    for item in items:
        if item not in ALL_AREAS:
            raise InvalidValueError(f"invalid area: {item!r}")
    if len(set(items)) != len(items):
        raise InvalidValueError(f"duplicate area in: {text!r}")
    return tuple(area for area in ALL_AREAS if area in items)


def _check_temp_root(temp_root: str) -> str:
    # The args are space-joined, so whitespace would split one path into two arguments.
    if not isinstance(temp_root, str) or not temp_root or re.search(r"\s", temp_root):
        raise InvalidValueError(f"invalid temp root: {temp_root!r}")
    return temp_root


def _check_area(area: str) -> str:
    if area not in REQUIRED_INPUTS:
        raise InvalidValueError(f"invalid area: {area!r}")
    return area


def required_inputs(areas: Sequence[str], temp_root: str) -> List[str]:
    """Return the full paths of every input of `areas`; each must be a regular file.

    lstat, not stat: a symlink is refused rather than followed, for the file and for every
    directory between `temp_root` and it. Inputs of areas that are not listed are never
    looked at, so stray artifacts are ignored.
    """
    _check_temp_root(temp_root)
    paths = []
    for area in areas:
        for rel in REQUIRED_INPUTS[_check_area(area)]:
            current = temp_root
            for part in os.path.dirname(rel).split("/"):
                if not part:
                    continue
                current = os.path.join(current, part)
                try:
                    is_dir = stat.S_ISDIR(os.lstat(current).st_mode)
                except OSError as exc:
                    raise MissingInputError(f"area {area}: directory of {rel} is not readable: {exc}") from exc
                if not is_dir:
                    raise MissingInputError(f"area {area}: directory of {rel} is not a real directory")
            full = os.path.join(temp_root, rel)
            try:
                mode = os.lstat(full).st_mode
            except OSError as exc:
                raise MissingInputError(f"area {area}: input {rel} is not readable: {exc}") from exc
            if not stat.S_ISREG(mode):
                raise MissingInputError(f"area {area}: input {rel} is not a regular file")
            paths.append(full)
    return paths


def extract_args(areas: Sequence[str], temp_root: str) -> List[str]:
    """Arguments for sonar_artifact_extract.py covering exactly `areas`.

    Each client report is passed as `--lcov`, each node-service report as `--node-service-lcov`
    (LCOV_FLAGS); `--lcov-out` follows once when a report of either area is passed.
    """
    _check_temp_root(temp_root)
    args: List[str] = []
    if AREA_JAVA in areas:
        tar, jacoco = REQUIRED_INPUTS[AREA_JAVA]
        args += [
            "--archive", os.path.join(temp_root, tar),
            "--jacoco", os.path.join(temp_root, jacoco),
            "--jacoco-out", os.path.join(temp_root, JACOCO_OUT),
        ]
    lcov_added = False
    for area in (AREA_CLIENT, AREA_NODE_SERVICE):
        if area in areas:
            for rel in REQUIRED_INPUTS[area]:
                args += [LCOV_FLAGS[area], os.path.join(temp_root, rel)]
                lcov_added = True
    if lcov_added:
        args += ["--lcov-out", os.path.join(temp_root, LCOV_OUT)]
    return args


def scanner_args(areas: Sequence[str], temp_root: str) -> str:
    """Scanner `-D` arguments for exactly `areas`, space-joined."""
    _check_temp_root(temp_root)
    parts = []
    if AREA_JAVA in areas:
        parts.append(f"-Dsonar.coverage.jacoco.xmlReportPaths={temp_root}/{JACOCO_OUT}")
    else:
        parts.append(f"-Dsonar.java.binaries={temp_root}/{NO_BINARIES_DIR}")
        parts.append(f"-Dsonar.coverage.jacoco.xmlReportPaths={temp_root}/{NO_JAVA_JACOCO}")
    if AREA_CLIENT in areas or AREA_NODE_SERVICE in areas:
        parts.append(f"-Dsonar.javascript.lcov.reportPaths={temp_root}/{LCOV_OUT}")
    return " ".join(parts)


def format_outputs(outputs: Mapping[str, str]) -> str:
    """Render `key=value` lines; refuses any value that could inject extra lines."""
    lines = []
    for key, value in outputs.items():
        if "\n" in value or "\r" in value:
            raise InvalidValueError(f"output {key} contains a newline")
        lines.append(f"{key}={value}")
    return "\n".join(lines) + "\n"


def _ensure_empty_dir(path: str) -> None:
    """Create `path` as an empty directory, or accept an existing real empty one."""
    try:
        os.mkdir(path)
        return
    except FileExistsError:
        pass
    except OSError as exc:
        raise InvalidValueError(f"cannot create {path}: {exc}") from exc
    mode = os.lstat(path).st_mode
    if not stat.S_ISDIR(mode):
        raise InvalidValueError(f"{path} exists and is not a real directory")
    if os.listdir(path):
        raise InvalidValueError(f"{path} exists and is not empty")


def _ensure_no_java_jacoco(path: str) -> None:
    """Write the trusted empty JaCoCo report, or accept an identical regular file."""
    expected = NO_JAVA_JACOCO_CONTENT.encode("utf-8")
    try:
        with open(path, "xb") as handle:
            handle.write(expected)
        return
    except FileExistsError:
        pass
    except OSError as exc:
        raise InvalidValueError(f"cannot create {path}: {exc}") from exc
    if not stat.S_ISREG(os.lstat(path).st_mode):
        raise InvalidValueError(f"{path} exists and is not a regular file")
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, "rb") as handle:
            content = handle.read(len(expected) + 1)
    except OSError as exc:
        raise InvalidValueError(f"cannot read {path}: {exc}") from exc
    if content != expected:
        raise InvalidValueError(f"{path} exists with unexpected content")


def _flag(areas: Sequence[str], area: str) -> str:
    return "true" if area in areas else "false"


def main(argv=None, env=None) -> int:
    env = os.environ if env is None else env
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    p_areas = sub.add_parser("areas", help="derive the covered areas")
    p_areas.add_argument("--mode", required=True, choices=(MODE_PR, MODE_PUSH))
    p_areas.add_argument("--base", default="")
    p_areas.add_argument("--head", default="")
    p_inputs = sub.add_parser("inputs", help="check inputs and print scanner arguments")
    p_inputs.add_argument("--areas", required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "areas":
            areas, reason = derive_areas(args.mode, args.base, args.head)
            sys.stdout.write(
                format_outputs(
                    {
                        "areas": ",".join(areas),
                        "java": _flag(areas, AREA_JAVA),
                        "client": _flag(areas, AREA_CLIENT),
                        "node_service": _flag(areas, AREA_NODE_SERVICE),
                    }
                )
            )
            print(f"sonar_changed_areas: {reason}", file=sys.stderr)
        else:
            areas = parse_areas(args.areas)
            temp_root = _check_temp_root(env.get(ENV_TEMP_ROOT, ""))
            required_inputs(areas, temp_root)
            if AREA_JAVA not in areas:
                _ensure_empty_dir(os.path.join(temp_root, NO_BINARIES_DIR))
                _ensure_no_java_jacoco(os.path.join(temp_root, NO_JAVA_JACOCO))
            sys.stdout.write(
                format_outputs(
                    {
                        "extract_args": " ".join(extract_args(areas, temp_root)),
                        "scanner_args": scanner_args(areas, temp_root),
                    }
                )
            )
    except AreasError as exc:
        print(f"sonar_changed_areas: {type(exc).__name__}: {exc}", file=sys.stderr)
        return EXIT_FAILURE
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
