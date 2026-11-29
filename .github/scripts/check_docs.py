#!/usr/bin/env python3
"""Documentation gates: the OpenAPI paths the docs name, and the self-hosting Compose quickstart.

Subcommands:
  openapi-path        every /api/docs/... path written after a Lowcoder host in docs/**/*.md is
                      one the server serves, as configured under `springdoc` in application.yaml.
  compose-quickstart  in the self-hosting guide, the files a section downloads (by `curl` or by
                      clicking a link) are enough for `docker compose config`, both branches name
                      the same files, and no Compose v1 command is left. The Deploy sections of
                      the all-in-one and separate-images setups must download a Compose file.

Exit 0: no finding. Exit 1: findings, one per line, each with file and line (a section's finding
names the line of its heading; a required heading that is absent altogether is reported at line 1). Exit 2: an input could not be read.

Limits: only the self-hosting guide is checked for the quickstart; other pages with downloads
are not parsed. `docker compose config` resolves files and starts nothing, so a quickstart that
resolves but does not run passes. It runs the local Compose version only, so it does not check
the minimum version the guide names. Downloads are recognised only in the two forms of the
guide: a raw.githubusercontent.com `curl ... -o $PWD/<name>` line, and a link whose text is the
file name pointing to github.com/.../blob/main/. OpenAPI paths after other hosts are ignored.
"""

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable, Dict, List, NamedTuple, Optional, Sequence, Tuple

EXIT_OK = 0
EXIT_FINDINGS = 1
EXIT_ERROR = 2

FIRST_LINE = 1  # where a finding about the file as a whole points

CHECK_OPENAPI_PATH = "openapi-path"
CHECK_COMPOSE_QUICKSTART = "compose-quickstart"

APPLICATION_YAML = Path("server/api-service/lowcoder-server/src/main/resources/application.yaml")
DOCS_DIR = Path("docs")
GUIDE = Path("docs/setup-and-run/self-hosting/README.md")

LOWCODER_HOSTS = r"(?:localhost:3000|<yourdomain>|<Lowcoder-Location>|lowcoder\.cloud)"
DOC_PATH_RE = re.compile(LOWCODER_HOSTS + r"(/api/docs/[A-Za-z0-9._/-]*[A-Za-z0-9_/-])")
SPRINGDOC_PATH_RES = {
    name: re.compile(r"^  " + name + r":\s*\n    path:\s*(\S+)", re.M)
    for name in ("api-docs", "swagger-ui")
}
SWAGGER_UI_WEBJAR_PAGE = "/api/docs/webjars/swagger-ui/index.html"

RAW_PREFIX = "https://raw.githubusercontent.com/lowcoder-org/lowcoder/main/"
BLOB_PREFIX = "https://github.com/lowcoder-org/lowcoder/blob/main/"
FILE_NAME = r"[A-Za-z0-9_-][A-Za-z0-9._-]*"
CURL_RE = re.compile(r"curl\s+(?:-\S+\s+)*" + re.escape(RAW_PREFIX) + r"([^\s<]+)\s+-o\s+\$PWD/(" + FILE_NAME + r")")
LINK_RE = re.compile(r"\[([A-Za-z0-9_-]*\.?[A-Za-z0-9._-]*\.(?:ya?ml|env))\]\(" + re.escape(BLOB_PREFIX) + r"([^)\s]+)\)")
HEADING_RE = re.compile(r"^(#{2,4}) ")
DEPLOY_HEADING = "#### Deploy"
REQUIRED_SECTION_ANCHORS = ("all-in-one", "multi")
COMPOSE_PATH_RE = re.compile(r"^deploy/docker/docker-compose[A-Za-z0-9-]*\.ya?ml$")
LEGACY_COMPOSE_RE = re.compile(
    r"(?<![\w/.-])docker-compose\s+(?:-f|up|down|pull|rm|logs|ps|start|stop|restart|exec|run|build|config|create)\b")

BRANCH_CURL = "curl"
BRANCH_CLICK = "click"

RunConfig = Callable[[Path], Tuple[int, str]]
Downloads = Dict[str, str]  # repository path -> file name in the quickstart directory


def openapi_path(root: Path) -> List[str]:
    """Return one finding per documented /api/docs path that the server does not serve."""
    yaml = (root / APPLICATION_YAML).read_text(encoding="utf-8")
    allowed = {SWAGGER_UI_WEBJAR_PAGE}
    for name, pattern in SPRINGDOC_PATH_RES.items():
        match = pattern.search(yaml)
        if not match:
            raise ValueError(f"{APPLICATION_YAML}: no springdoc {name} path")
        allowed.add(match.group(1))
    if not (root / DOCS_DIR).is_dir():
        raise FileNotFoundError(f"{DOCS_DIR} is not a directory")
    findings = []
    for doc in sorted((root / DOCS_DIR).rglob("*.md")):
        for number, line in enumerate(doc.read_text(encoding="utf-8").splitlines(), 1):
            for match in DOC_PATH_RE.finditer(line):
                if match.group(1) not in allowed:
                    findings.append(f"{doc.relative_to(root)}:{number}: {match.group(0)} is not served "
                                    f"(allowed: {', '.join(sorted(allowed))})")
    return findings


class Section(NamedTuple):
    title: str
    number: int  # line of the heading, 1-based
    lines: List[str]


def sections(text: str) -> List[Section]:
    """Split the guide at its ##, ### and #### headings."""
    result = [Section("(top)", FIRST_LINE, [])]
    for number, line in enumerate(text.splitlines(), 1):
        if HEADING_RE.match(line):
            result.append(Section(line.strip(), number, []))
        else:
            result[-1].lines.append(line)
    return result


def anchor_of(title: str) -> Optional[str]:
    return next((a for a in REQUIRED_SECTION_ANCHORS if f'id="{a}"' in title), None)


def required_deploy_sections(parts: Sequence[Section]) -> Dict[str, int]:
    """Map each required anchor to the index of the first Deploy section below its ### heading."""
    found: Dict[str, int] = {}
    anchor = None
    for index, (title, _, _) in enumerate(parts):
        level = HEADING_RE.match(title)
        if level and len(level.group(1)) < 4:
            anchor = anchor_of(title)
        elif anchor and title == DEPLOY_HEADING and anchor not in found:
            found[anchor] = index
    return found


def compose_config(compose_file: Path) -> Tuple[int, str]:
    """Run `docker compose config` on the file; return the exit code and the first error line."""
    done = subprocess.run(["docker", "compose", "-f", str(compose_file), "config", "--quiet"],
                          cwd=compose_file.parent, capture_output=True, text=True, check=False)
    return done.returncode, (done.stderr.strip().splitlines() or [""])[0]


def check_downloads(root: Path, where: str, downloads: Downloads, run_config: RunConfig) -> List[str]:
    """Put exactly the downloaded files into an empty directory and resolve each Compose file."""
    findings = []
    with tempfile.TemporaryDirectory(prefix="check-docs-") as work:
        workdir = Path(work)
        for repo_path, name in downloads.items():
            source = (root / repo_path).resolve()
            if not source.is_relative_to(root.resolve()) or not source.is_file():
                findings.append(f"{where}: downloads {repo_path}, which is not in the repository")
                continue
            shutil.copyfile(source, workdir / name)
        for repo_path, name in downloads.items():
            if not COMPOSE_PATH_RE.match(repo_path) or not (workdir / name).is_file():
                continue
            code, message = run_config(workdir / name)
            if code != 0:
                findings.append(f"{where}: with only {', '.join(downloads.values())}, "
                                f"'docker compose -f {name} config' fails: {message.replace(work, '<dir>')}")
    return findings


def compose_quickstart(root: Path, run_config: RunConfig = compose_config) -> List[str]:
    """Return the findings of the self-hosting guide's Compose quickstart."""
    text = (root / GUIDE).read_text(encoding="utf-8")
    findings = [f"{GUIDE}:{number}: runs the Compose v1 command 'docker-compose'"
                for number, line in enumerate(text.splitlines(), 1) if LEGACY_COMPOSE_RE.search(line)]
    parts = sections(text)
    required = required_deploy_sections(parts)
    for anchor in REQUIRED_SECTION_ANCHORS:
        if anchor not in required:
            where = next((f"{GUIDE}:{p.number}" for p in parts if anchor_of(p.title) == anchor), f"{GUIDE}:{FIRST_LINE}")
            findings.append(f"{where}: no '{DEPLOY_HEADING}' section below the heading with id \"{anchor}\"")
    required_names = {index: anchor for anchor, index in required.items()}
    for index, (heading, number, lines) in enumerate(parts):
        body = "\n".join(lines)
        branches: Dict[str, Downloads] = {
            BRANCH_CURL: {path: name for path, name in CURL_RE.findall(body)},
            BRANCH_CLICK: {path: name for name, path in LINK_RE.findall(body)},
        }
        title = f"{heading} of {required_names[index]}" if index in required_names else heading
        where = f"{GUIDE}:{number} [{title}]"
        if index in required_names:
            for branch, downloads in branches.items():
                if not any(COMPOSE_PATH_RE.match(path) for path in downloads):
                    findings.append(f"{where}: no Compose file in the Deploy section's {branch} branch")
        if not any(branches.values()):
            continue
        for branch, other in ((BRANCH_CLICK, BRANCH_CURL), (BRANCH_CURL, BRANCH_CLICK)):
            missing = sorted(set(branches[other]) - set(branches[branch]))
            if missing:
                findings.append(f"{where}: the {branch} branch does not name {', '.join(missing)}")
        checked: List[Downloads] = []
        for downloads in branches.values():
            if downloads and downloads not in checked:
                checked.append(downloads)
                findings.extend(f for f in check_downloads(root, where, downloads, run_config) if f not in findings)
    return findings


def main(argv: Sequence[str], run_config: RunConfig = compose_config) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("check", choices=[CHECK_OPENAPI_PATH, CHECK_COMPOSE_QUICKSTART])
    parser.add_argument("--root", type=Path, default=Path("."))
    args = parser.parse_args(argv)
    try:
        if args.check == CHECK_OPENAPI_PATH:
            findings = openapi_path(args.root)
        else:
            findings = compose_quickstart(args.root, run_config)
    except (OSError, ValueError) as error:
        print(f"check_docs {args.check}: {error}", file=sys.stderr)
        return EXIT_ERROR
    for finding in findings:
        print(finding)
    print(f"check_docs {args.check}: {len(findings)} finding(s)")
    return EXIT_FINDINGS if findings else EXIT_OK


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
