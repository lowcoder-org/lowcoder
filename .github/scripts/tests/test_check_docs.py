import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import check_docs as cd  # noqa: E402

NEEDS = "# needs: "
COMPOSE = "deploy/docker/docker-compose.yaml"
COMPOSE_MULTI = "deploy/docker/docker-compose-multi.yaml"
ENV = "deploy/docker/default.env"
ENV_MULTI = "deploy/docker/default-multi.env"
AIO_FILES = {COMPOSE: "docker-compose.yml", ENV: "default.env"}
MULTI_FILES = {COMPOSE_MULTI: "docker-compose-multi.yml", ENV: "default.env", ENV_MULTI: "default-multi.env"}
YAML = ("springdoc:\n  api-docs:\n    path: /api/docs/openapi.json\n"
        "  swagger-ui:\n    path: /api/docs/swagger-ui\n")


def fake_config(compose_file):
    """Stands in for `docker compose config`: the files named in `# needs:` lines must be there."""
    for line in compose_file.read_text(encoding="utf-8").splitlines():
        if line.startswith(NEEDS) and not (compose_file.parent / line[len(NEEDS):]).is_file():
            return 1, f"env file {compose_file.parent / line[len(NEEDS):]} not found"
    return 0, ""


def curls(files):
    return "".join(f"curl {cd.RAW_PREFIX}{path} -o $PWD/{name}\n" for path, name in files.items())


def links(files):
    return " ".join(f"[{name}]({cd.BLOB_PREFIX}{path})" for path, name in files.items()) + "\n"


def guide(aio_curl=AIO_FILES, aio_click=AIO_FILES, multi=MULTI_FILES, extra="", with_multi=True):
    text = (f"# Self-hosting\n[Docker Compose]({cd.BLOB_PREFIX}{COMPOSE_MULTI})\n"
            '### All-in-one image <a id="all-in-one"></a>\n#### Prerequisites\n#### Deploy\n'
            f"{links(aio_click)}{curls(aio_curl)}docker compose up -d\n{extra}")
    if with_multi:
        text += ('### Separate images <a id="multi"></a>\n#### Deploy\n'
                 f"{links(multi)}{curls(multi)}")
    return text


class TreeTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.write(str(cd.APPLICATION_YAML), YAML)
        self.write(COMPOSE, NEEDS + "default.env\n")
        self.write(COMPOSE_MULTI, NEEDS + "default.env\n" + NEEDS + "default-multi.env\n")
        self.write(ENV, "A=1\n")
        self.write(ENV_MULTI, "B=1\n")
        self.write(str(cd.GUIDE), guide())

    def write(self, relative, content):
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def quickstart(self):
        findings = cd.compose_quickstart(self.root, fake_config)
        print("\n".join(findings))
        return findings

    def run_main(self, check):
        with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()) as err:
            code = cd.main([check, "--root", str(self.root)], fake_config)
        print(out.getvalue() + err.getvalue())
        return code


class OpenApiPathTest(TreeTest):
    def test_served_paths_pass(self):
        self.write("docs/api.md", "<Lowcoder-Location>/api/docs/openapi.json.\n"
                                  "localhost:3000/api/docs/webjars/swagger-ui/index.html\n")
        self.assertEqual([], cd.openapi_path(self.root))

    def test_a_path_the_server_does_not_serve_is_a_finding_with_file_and_line(self):
        self.write("docs/api.md", "text\nhttps://<yourdomain>/api/docs/api-docs\n")
        findings = cd.openapi_path(self.root)
        self.assertEqual(1, len(findings), findings)
        self.assertIn("docs/api.md:2: <yourdomain>/api/docs/api-docs is not served", findings[0])

    def test_an_external_host_is_ignored(self):
        self.write("docs/api.md", "https://example.org/api/docs/api-docs\n")
        self.assertEqual([], cd.openapi_path(self.root))

    def test_a_missing_springdoc_path_is_an_error(self):
        self.write(str(cd.APPLICATION_YAML), "springdoc:\n  api-docs:\n    path: /api/docs/openapi.json\n")
        self.assertEqual(cd.EXIT_ERROR, self.run_main(cd.CHECK_OPENAPI_PATH))


class ComposeQuickstartTest(TreeTest):
    def assert_finding(self, findings, *parts):
        self.assertTrue(any(all(part in f for part in parts) for f in findings), (parts, findings))

    def test_a_complete_guide_passes(self):
        self.assertEqual([], self.quickstart())

    def test_a_section_missing_a_needed_file_fails_and_passes_once_it_is_downloaded(self):
        short = {COMPOSE: "docker-compose.yml"}
        self.write(str(cd.GUIDE), guide(aio_curl=short, aio_click=short))
        self.assert_finding(self.quickstart(), "all-in-one", "env file <dir>/default.env not found")
        self.write(str(cd.GUIDE), guide())
        self.assertEqual([], self.quickstart())

    def test_the_v1_command_is_a_finding(self):
        self.write(str(cd.GUIDE), guide(extra="docker-compose -f docker-compose.yml up -d\n"))
        findings = self.quickstart()
        self.assertEqual(1, len(findings), findings)
        self.assert_finding(findings, "Compose v1 command")

    def test_a_download_of_a_missing_path_is_a_finding(self):
        files = dict(AIO_FILES, **{"deploy/docker/gone.env": "gone.env"})
        self.write(str(cd.GUIDE), guide(aio_curl=files, aio_click=files))
        self.assert_finding(self.quickstart(), "deploy/docker/gone.env, which is not in the repository")

    def test_a_path_outside_the_repository_is_not_copied(self):
        files = dict(AIO_FILES, **{"../outside.env": "outside.env"})
        self.write(str(cd.GUIDE), guide(aio_curl=files, aio_click=files))
        self.assert_finding(self.quickstart(), "../outside.env, which is not in the repository")

    def test_a_click_branch_with_fewer_files_names_the_missing_path(self):
        self.write(str(cd.GUIDE), guide(aio_click={COMPOSE: "docker-compose.yml"}))
        self.assert_finding(self.quickstart(), f"the click branch does not name {ENV}")

    def test_a_guide_without_the_multi_image_deploy_section_is_a_finding(self):
        self.write(str(cd.GUIDE), guide(with_multi=False))
        self.assert_finding(self.quickstart(), f"{cd.GUIDE}:{cd.FIRST_LINE}: ", 'id "multi"')

    def test_a_deploy_section_without_a_compose_file_is_a_finding(self):
        self.write(str(cd.GUIDE), guide(aio_curl={}, aio_click={}))
        findings = self.quickstart()
        for branch in (cd.BRANCH_CURL, cd.BRANCH_CLICK):
            self.assert_finding(findings, f"no Compose file in the Deploy section's {branch} branch")

    def test_downloads_under_prerequisites_do_not_count_for_the_deploy_section(self):
        text = guide(aio_curl={}, aio_click={}).replace(
            "#### Prerequisites\n", "#### Prerequisites\n" + links(AIO_FILES) + curls(AIO_FILES))
        self.write(str(cd.GUIDE), text)
        self.assert_finding(self.quickstart(), "no Compose file in the Deploy section")


class LineNumberTest(TreeTest):
    def line_of(self, text, start):
        return next(n for n, line in enumerate(text.splitlines(), 1) if line.startswith(start))

    def test_every_section_finding_names_the_line_of_its_heading(self):
        files = dict(AIO_FILES, **{"deploy/docker/gone.env": "gone.env"})
        short = {COMPOSE: "docker-compose.yml"}
        text = guide(aio_curl=files, aio_click=short)
        self.write(str(cd.GUIDE), text)
        findings = self.quickstart()
        expected = f"{cd.GUIDE}:{self.line_of(text, '#### Deploy')} [#### Deploy of all-in-one]: "
        self.assertGreaterEqual(len(findings), 3, findings)  # missing path, failed config, branch mismatch
        for finding in findings:
            self.assertTrue(finding.startswith(expected), (expected, finding))

    def test_a_missing_deploy_section_names_the_line_of_its_setup_heading(self):
        text = guide(with_multi=False) + '### Separate images <a id="multi"></a>\n'
        self.write(str(cd.GUIDE), text)
        expected = f"{cd.GUIDE}:{self.line_of(text, '### Separate')}: no '#### Deploy' section"
        self.assertTrue(any(f.startswith(expected) for f in self.quickstart()), expected)


class MainTest(TreeTest):
    def test_exit_codes(self):
        self.assertEqual(cd.EXIT_OK, self.run_main(cd.CHECK_COMPOSE_QUICKSTART))
        self.assertEqual(cd.EXIT_OK, self.run_main(cd.CHECK_OPENAPI_PATH))
        self.write(str(cd.GUIDE), guide(with_multi=False))
        self.assertEqual(cd.EXIT_FINDINGS, self.run_main(cd.CHECK_COMPOSE_QUICKSTART))
        (self.root / cd.GUIDE).unlink()
        self.assertEqual(cd.EXIT_ERROR, self.run_main(cd.CHECK_COMPOSE_QUICKSTART))


if __name__ == "__main__":
    unittest.main()
