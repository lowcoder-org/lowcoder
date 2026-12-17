import contextlib
import io
import os
import sys
import tarfile
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import sonar_artifact_extract as ex  # noqa: E402

DIR_A = "server/api-service/lowcoder-domain/target"
DIR_B = "server/api-service/lowcoder-plugins/mongoPlugin/target"
ALLOWED = [DIR_A, DIR_B]
SRC = "client/packages/lowcoder/src"
A_TS = f"{SRC}/a.ts"
B_TS = f"{SRC}/b.ts"
NODE_SRC = "server/node-service/src"
NODE_TS = f"{NODE_SRC}/a.ts"
NODE_DTS = f"{NODE_SRC}/global.d.ts"
SDK_CJS = "client/packages/lowcoder-sdk-webpack-bundle/scripts/x.cjs"
# jest's shape: a TN line before every record, function lines, DA and BRDA lines, totals.
GOOD_LCOV = (
    f"TN:\nSF:{A_TS}\nFN:1,f\nFNF:1\nFNH:1\nFNDA:1,f\nDA:1,1\nDA:2,0\nLF:2\nLH:1\n"
    "BRDA:1,0,0,1\nBRDA:1,0,1,-\nBRF:2\nBRH:1\nend_of_record\n"
    f"TN:\nSF:{B_TS}\nDA:1,5\nLF:1\nLH:1\nend_of_record\n"
)
CANONICAL = (
    f"SF:{A_TS}\nDA:1,1\nDA:2,0\nBRDA:1,0,0,1\nBRDA:1,0,1,-\nend_of_record\n"
    f"SF:{B_TS}\nDA:1,5\nend_of_record\n"
)


MODULE = "server/api-service/lowcoder-domain"
JAVA_DIR = f"{MODULE}/src/main/java/org/lowcoder"
JACOCO_PROLOG = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<!DOCTYPE report PUBLIC "-//JACOCO//DTD Report 1.1//EN" "report.dtd">'
)
# JaCoCo's shape: session, group, package, class with method and counters, source file with lines.
JACOCO_GROUP = (
    '<group name="lowcoder-domain"><package name="org/lowcoder">'
    '<class name="org/lowcoder/A" sourcefilename="A.java">'
    '<method name="m" desc="()V" line="1"><counter type="LINE" missed="0" covered="1"/></method>'
    '<counter type="LINE" missed="0" covered="1"/></class>'
    '<sourcefile name="A.java"><line nr="1" mi="0" ci="3" mb="0" cb="0"/>'
    '<line nr="2" mi="1" ci="2" mb="1" cb="1"/><counter type="LINE" missed="1" covered="1"/></sourcefile>'
    '<counter type="LINE" missed="1" covered="1"/></package><counter type="LINE" missed="1" covered="1"/></group>'
)


def jacoco_xml(inner=JACOCO_GROUP, prolog=JACOCO_PROLOG, name="lowcoder-test"):
    """A JaCoCo report: the real prolog, a session and `inner`, as bytes."""
    return (
        f'{prolog}<report name="{name}"><sessioninfo id="s" start="1" dump="2"/>{inner}'
        '<counter type="LINE" missed="1" covered="1"/></report>'
    ).encode("utf-8")


class Base(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.tmp = Path(self._tmp.name)
        self.props = self.tmp / "sonar-project.properties"
        self.props.write_text(
            "sonar.projectKey=x\nsonar.java.binaries=" + ",".join(ALLOWED) + "\n", encoding="utf-8"
        )
        self.workspace = self.tmp / "ws"
        for d in ALLOWED:
            (self.workspace / Path(d).parent).mkdir(parents=True)
        self.staging = self.tmp / "staging"
        self.archive = self.tmp / "a.tar"

    def build_tar(self, entries):
        """entries: list of (name, kind, payload); kind in file|dir|sym|hard|fifo|chr."""
        with tarfile.open(self.archive, "w:") as tf:
            for name, kind, payload in entries:
                info = tarfile.TarInfo(name)
                if kind == "file":
                    data = payload if payload is not None else b"x"
                    info.size = len(data)
                    tf.addfile(info, io.BytesIO(data))
                elif kind == "dir":
                    info.type = tarfile.DIRTYPE
                    info.mode = 0o755
                    tf.addfile(info)
                elif kind == "sym":
                    info.type = tarfile.SYMTYPE
                    info.linkname = payload
                    tf.addfile(info)
                elif kind == "hard":
                    info.type = tarfile.LNKTYPE
                    info.linkname = payload
                    tf.addfile(info)
                elif kind == "fifo":
                    info.type = tarfile.FIFOTYPE
                    tf.addfile(info)
                elif kind == "chr":
                    info.type = tarfile.CHRTYPE
                    tf.addfile(info)

    def good_entries(self):
        entries = []
        for d in ALLOWED:
            entries.append((d, "dir", None))
            entries.append((f"{d}/classes/A.class", "file", b"\xca\xfe"))
        return entries

    def make_sources(self, **files):
        """Source files below the workspace; default: a.ts with 3 lines and b.ts with 2."""
        files = files or {"a.ts": "1\n2\n3\n", "b.ts": "1\n2\n"}
        directory = self.workspace / SRC
        directory.mkdir(parents=True, exist_ok=True)
        for name, text in files.items():
            (directory / name).write_text(text, encoding="utf-8")

    def write_lcov(self, text, directory="lcov"):
        """A report `lcov.info` in its own directory below the temp root; returns its path."""
        folder = self.tmp / directory
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / "lcov.info"
        path.write_bytes(text if isinstance(text, bytes) else text.encode("utf-8"))
        return str(path)

    def output_path(self):
        folder = self.tmp / "out"
        folder.mkdir(exist_ok=True)
        return str(folder / "canonical.info")

    def write_jacoco(self, data, directory="jacoco"):
        """A report `jacoco.xml` in its own directory below the temp root; returns its path."""
        folder = self.tmp / directory
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / "jacoco.xml"
        path.write_bytes(data if isinstance(data, bytes) else data.encode("utf-8"))
        return str(path)

    def jacoco_output_path(self):
        folder = self.tmp / "jacoco-out"
        folder.mkdir(exist_ok=True)
        return str(folder / "canonical.xml")

    def make_node_sources(self, **files):
        """Source files of node-service below the workspace; default: a.ts with 3 lines."""
        files = files or {"a.ts": "1\n2\n3\n"}
        directory = self.workspace / NODE_SRC
        directory.mkdir(parents=True, exist_ok=True)
        for name, text in files.items():
            (directory / name).write_text(text, encoding="utf-8")

    def make_java(self, directory=JAVA_DIR, name="A.java", text="1\n2\n3\n"):
        """A Java source file below the workspace; default: A.java with 3 lines in the domain module."""
        folder = self.workspace / directory
        folder.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text(text, encoding="utf-8")

    def run_extract(self, **kwargs):
        return ex.extract_and_place(
            str(self.props), str(self.archive), str(self.staging), str(self.workspace), **kwargs
        )


class PropertiesTest(Base):
    def write_props(self, text):
        self.props.write_text(text, encoding="utf-8")

    def test_parse_ok(self):
        self.assertEqual(ex.parse_allowed_dirs(str(self.props)), ALLOWED)

    def test_missing_key(self):
        self.write_props("sonar.projectKey=x\n")
        with self.assertRaises(ex.PropertiesError):
            ex.parse_allowed_dirs(str(self.props))

    def test_malformed_entries(self):
        for bad in [
            "../etc/target",
            "server/api-service/../../etc/target",
            "server/api-service/a/target,",
            "/abs/target",
            "server/api-service/a/b",
            "server/api-service//a/target",
            f"{DIR_A},{DIR_A}",
        ]:
            with self.subTest(entry=bad):
                self.write_props(f"sonar.java.binaries={bad}\n")
                with self.assertRaises(ex.PropertiesError):
                    ex.parse_allowed_dirs(str(self.props))

    def test_allowed_dir_regex_rejects_trailing_newline(self):
        self.assertIsNotNone(ex.ALLOWED_DIR_RE.fullmatch(DIR_A))
        self.assertIsNone(ex.ALLOWED_DIR_RE.fullmatch(DIR_A + "\n"))

    def test_unreadable_file(self):
        with self.assertRaises(ex.PropertiesError):
            ex.parse_allowed_dirs(str(self.tmp / "missing.properties"))

    def test_real_repo_properties_parse(self):
        repo_props = Path(__file__).resolve().parents[3] / "sonar-project.properties"
        dirs = ex.parse_allowed_dirs(str(repo_props))
        self.assertGreater(len(dirs), 0)


class ExtractTest(Base):
    def test_happy_path_places_dirs(self):
        self.build_tar(self.good_entries())
        self.run_extract()
        for d in ALLOWED:
            self.assertTrue((self.workspace / d / "classes" / "A.class").is_file(), d)

    def test_rejects_parent_traversal(self):
        self.build_tar(self.good_entries() + [(f"{DIR_A}/../../../../.git/config", "file", b"x")])
        with self.assertRaises(ex.MemberError):
            self.run_extract()
        self.assertFalse(self.staging.exists())

    def test_rejects_target_dotdot_src(self):
        self.build_tar(self.good_entries() + [(f"{DIR_A}/../src/Evil.java", "file", b"x")])
        with self.assertRaises(ex.MemberError):
            self.run_extract()

    def test_rejects_absolute_member(self):
        self.build_tar(self.good_entries() + [("/tmp/x", "file", b"x")])
        with self.assertRaises(ex.MemberError):
            self.run_extract()

    def test_rejects_special_member_types(self):
        for kind, payload in [("sym", "/etc"), ("hard", f"{DIR_A}/classes/A.class"), ("fifo", None), ("chr", None)]:
            with self.subTest(kind=kind):
                self.build_tar(self.good_entries() + [(f"{DIR_A}/classes/L", kind, payload)])
                with self.assertRaises(ex.MemberError):
                    self.run_extract()
                self.assertFalse(self.staging.exists())

    def test_rejects_member_outside_allowlist(self):
        for name in ["server/api-service/lowcoder-server/src/A.java", ".git/config", f"{DIR_A}x/A.class"]:
            with self.subTest(name=name):
                self.build_tar(self.good_entries() + [(name, "file", b"x")])
                with self.assertRaises(ex.MemberError):
                    self.run_extract()

    def test_rejects_backslash_and_empty_segments(self):
        for name in [f"{DIR_A}\\x", f"{DIR_A}//x", f"{DIR_A}/./x"]:
            with self.subTest(name=name):
                self.build_tar(self.good_entries() + [(name, "file", b"x")])
                with self.assertRaises(ex.MemberError):
                    self.run_extract()

    def test_missing_allowed_dir(self):
        self.build_tar([(DIR_A, "dir", None), (f"{DIR_A}/classes/A.class", "file", b"x")])
        with self.assertRaises(ex.ArchiveError):
            self.run_extract()
        self.assertFalse((self.workspace / DIR_A).exists())

    def test_workspace_ancestor_is_symlink(self):
        elsewhere = self.tmp / "elsewhere"
        elsewhere.mkdir()
        module = self.workspace / Path(DIR_A).parent
        module.rmdir()
        os.symlink(elsewhere, module)
        self.build_tar(self.good_entries())
        with self.assertRaises(ex.PlacementError):
            self.run_extract()
        self.assertEqual(list(elsewhere.iterdir()), [])

    def test_missing_workspace_ancestor_is_rejected_not_created(self):
        module = self.workspace / Path(DIR_B).parent
        module.rmdir()
        self.build_tar(self.good_entries())
        with self.assertRaises(ex.PlacementError):
            self.run_extract()
        self.assertFalse(module.exists())

    def test_unsafe_later_destination_leaves_nothing_placed(self):
        # DIR_A is safe, DIR_B's module dir is a symlink: nothing may be moved, not even DIR_A.
        elsewhere = self.tmp / "elsewhere"
        elsewhere.mkdir()
        module = self.workspace / Path(DIR_B).parent
        module.rmdir()
        os.symlink(elsewhere, module)
        self.build_tar(self.good_entries())
        with self.assertRaises(ex.PlacementError):
            self.run_extract()
        self.assertFalse((self.workspace / DIR_A).exists())
        self.assertEqual(list(elsewhere.iterdir()), [])

    def test_rename_failure_is_a_placement_error(self):
        self.build_tar(self.good_entries())
        original = os.rename

        def failing_rename(src, dst):
            raise OSError(18, "Invalid cross-device link")

        os.rename = failing_rename
        try:
            with self.assertRaises(ex.PlacementError):
                self.run_extract()
        finally:
            os.rename = original

    def test_destination_already_exists(self):
        (self.workspace / DIR_A).mkdir()
        self.build_tar(self.good_entries())
        with self.assertRaises(ex.PlacementError):
            self.run_extract()

    def test_destination_is_symlink(self):
        elsewhere = self.tmp / "elsewhere"
        elsewhere.mkdir()
        os.symlink(elsewhere, self.workspace / DIR_A)
        self.build_tar(self.good_entries())
        with self.assertRaises(ex.PlacementError):
            self.run_extract()
        self.assertEqual(list(elsewhere.iterdir()), [])

    def test_staging_must_not_exist(self):
        self.staging.mkdir()
        self.build_tar(self.good_entries())
        with self.assertRaises(ex.PlacementError):
            self.run_extract()

    def test_member_limit(self):
        self.build_tar(self.good_entries())
        with self.assertRaises(ex.ArchiveError):
            self.run_extract(max_members=2)

    def test_total_bytes_limit(self):
        self.build_tar(self.good_entries())
        with self.assertRaises(ex.ArchiveError):
            self.run_extract(max_total_bytes=1)

    def test_compressed_archive_rejected(self):
        self.archive = self.tmp / "a.tar.gz"
        with tarfile.open(self.archive, "w:gz") as tf:
            info = tarfile.TarInfo(f"{DIR_A}/classes/A.class")
            info.size = 1
            tf.addfile(info, io.BytesIO(b"x"))
        with self.assertRaises(ex.ArchiveError):
            self.run_extract()

    def test_not_a_tar(self):
        self.archive.write_bytes(b"not a tar")
        with self.assertRaises(ex.ArchiveError):
            self.run_extract()

    def test_missing_archive(self):
        with self.assertRaises(ex.ArchiveError):
            self.run_extract()

    def cli_args(self, **overrides):
        """The CLI arguments. A value that is a list repeats its flag; None leaves the flag out."""
        self.make_sources()
        if "--jacoco" not in overrides:
            self.make_java()
        values = {
            "--properties": str(self.props),
            "--archive": str(self.archive),
            "--lcov": [] if "--lcov" in overrides else [self.write_lcov(GOOD_LCOV)],
            "--lcov-out": self.output_path(),
            "--jacoco": self.write_jacoco(jacoco_xml()),
            "--jacoco-out": self.jacoco_output_path(),
            "--staging": str(self.staging),
            "--workspace": str(self.workspace),
        }
        values.update(overrides)
        args = []
        for flag, value in values.items():
            if value is None:
                continue
            for item in value if isinstance(value, list) else [value]:
                args += [flag, str(item)]
        return args

    def cli_env(self):
        return {ex.ENV_TEMP_ROOT: str(self.tmp), ex.ENV_WORKSPACE_ROOT: str(self.workspace)}

    def run_main(self, args, env):
        """Returns (exit code, stderr, stdout)."""
        stderr, stdout = io.StringIO(), io.StringIO()
        original = sys.stderr, sys.stdout
        sys.stderr, sys.stdout = stderr, stdout
        try:
            code = ex.main(args, env)
        finally:
            sys.stderr, sys.stdout = original
        return code, stderr.getvalue(), stdout.getvalue()

    def test_main_happy_path(self):
        self.build_tar(self.good_entries())
        args = self.cli_args()
        code, err, out = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_OK, err)
        self.assertTrue((self.workspace / DIR_A / "classes" / "A.class").is_file())
        self.assertEqual(
            out.splitlines(),
            [
                "validated lcov coverage report: 2 source files",
                "placed compiled classes into the workspace",
                "validated JaCoCo report: 1 source files",
            ],
        )
        self.assertEqual(Path(args[args.index("--lcov-out") + 1]).read_text(encoding="utf-8"), CANONICAL)

    def test_main_returns_nonzero_with_specific_message(self):
        self.build_tar(self.good_entries() + [("/tmp/x", "file", b"x")])
        code, err, _ = self.run_main(self.cli_args(), self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("MemberError", err)

    def test_main_rejects_each_path_outside_its_root(self):
        self.build_tar(self.good_entries())
        outside = tempfile.TemporaryDirectory()
        self.addCleanup(outside.cleanup)
        elsewhere = os.path.join(outside.name, "x")
        for flag in [
            "--properties", "--archive", "--staging", "--workspace", "--lcov", "--node-service-lcov",
            "--lcov-out", "--jacoco", "--jacoco-out"
        ]:
            with self.subTest(flag=flag):
                code, err, _ = self.run_main(self.cli_args(**{flag: elsewhere}), self.cli_env())
                self.assertEqual(code, ex.EXIT_FAILURE)
                self.assertIn("PathConfinementError", err)
                self.assertIn(flag, err)
        self.assertFalse(self.staging.exists())
        self.assertFalse((self.workspace / DIR_A).exists())

    def test_main_rejects_dotdot_escape(self):
        self.build_tar(self.good_entries())
        escape = str(self.tmp / ".." / "escape")
        code, err, _ = self.run_main(self.cli_args(**{"--staging": escape}), self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("PathConfinementError", err)

    def test_main_requires_trusted_roots_in_env(self):
        self.build_tar(self.good_entries())
        for missing in [ex.ENV_TEMP_ROOT, ex.ENV_WORKSPACE_ROOT]:
            with self.subTest(missing=missing):
                env = self.cli_env()
                del env[missing]
                code, err, _ = self.run_main(self.cli_args(), env)
                self.assertEqual(code, ex.EXIT_FAILURE)
                self.assertIn("PathConfinementError", err)


    def test_main_input_groups_are_all_or_nothing(self):
        """One flag of a group alone is a usage error; so is giving no input, or --lcov-out without reports."""
        self.build_tar(self.good_entries())
        node = self.write_lcov(f"TN:\nSF:{NODE_TS}\nDA:1,2\nend_of_record\n", "node")
        self.make_node_sources()
        cases = {
            "archive alone": {"--lcov": [], "--lcov-out": None, "--jacoco": None, "--jacoco-out": None},
            "jacoco alone": {"--lcov": [], "--lcov-out": None, "--archive": None, "--jacoco-out": None},
            "jacoco-out alone": {"--lcov": [], "--lcov-out": None, "--archive": None, "--jacoco": None},
            "archive and jacoco": {"--lcov": [], "--lcov-out": None, "--jacoco-out": None},
            "lcov without lcov-out": {"--lcov-out": None, "--archive": None, "--jacoco": None, "--jacoco-out": None},
            "lcov-out without reports": {
                "--lcov": [], "--archive": None, "--jacoco": None, "--jacoco-out": None
            },
            "node-service without lcov-out": {
                "--lcov": [], "--lcov-out": None, "--node-service-lcov": [node],
                "--archive": None, "--jacoco": None, "--jacoco-out": None,
            },
            "no input at all": {
                "--lcov": [], "--lcov-out": None, "--archive": None, "--jacoco": None, "--jacoco-out": None
            },
        }
        for label, overrides in cases.items():
            with self.subTest(case=label):
                with self.assertRaises(SystemExit) as raised, contextlib.redirect_stderr(io.StringIO()):
                    ex.main(self.cli_args(**overrides), self.cli_env())
                self.assertEqual(raised.exception.code, 2)
        self.assertFalse((self.workspace / DIR_A).exists())
        self.assertFalse(self.staging.exists())

    def test_main_java_only_places_classes_and_checks_jacoco(self):
        self.build_tar(self.good_entries())
        args = self.cli_args(**{"--lcov": [], "--lcov-out": None})
        code, err, out = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_OK, err)
        self.assertEqual(
            out.splitlines(),
            ["placed compiled classes into the workspace", "validated JaCoCo report: 1 source files"],
        )
        self.assertTrue((self.workspace / DIR_A / "classes" / "A.class").is_file())
        self.assertTrue(Path(args[args.index("--jacoco-out") + 1]).is_file())

    def test_main_lcov_only_places_no_classes_and_reads_no_java_input(self):
        """A scan without the Java area: the reports are checked, nothing is extracted, no Java input is needed."""
        args = self.cli_args(**{"--archive": None, "--jacoco": None, "--jacoco-out": None})
        self.assertNotIn(str(self.archive), args)  # the tarball does not even exist
        code, err, out = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_OK, err)
        self.assertEqual(out.splitlines(), ["validated lcov coverage report: 2 source files"])
        self.assertFalse((self.workspace / DIR_A).exists())
        self.assertFalse(self.staging.exists())
        self.assertEqual(Path(args[args.index("--lcov-out") + 1]).read_text(encoding="utf-8"), CANONICAL)

    def test_main_node_service_only(self):
        self.make_node_sources()
        node = self.write_lcov(f"TN:\nSF:{NODE_TS}\nDA:1,2\nend_of_record\n", "node")
        args = self.cli_args(**{
            "--lcov": [], "--node-service-lcov": [node],
            "--archive": None, "--jacoco": None, "--jacoco-out": None,
        })
        code, err, out = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_OK, err)
        self.assertEqual(out.splitlines(), ["validated lcov coverage report: 1 source files"])
        self.assertEqual(
            Path(args[args.index("--lcov-out") + 1]).read_text(encoding="utf-8"),
            f"SF:{NODE_TS}\nDA:1,2\nend_of_record\n",
        )

    def test_main_java_only_still_refuses_a_bad_jacoco_report(self):
        self.build_tar(self.good_entries())
        bad = self.write_jacoco(b"not xml", "jacoco-bad")
        args = self.cli_args(**{"--lcov": [], "--lcov-out": None, "--jacoco": bad})
        self.make_java()
        code, err, _ = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("JacocoReportError", err)

    def test_main_bad_report_places_no_classes(self):
        self.build_tar(self.good_entries())
        bad = self.write_lcov("TN:\nXX:1\n")
        code, err, out = self.run_main(self.cli_args(**{"--lcov": [bad]}), self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("CoverageReportError", err)
        self.assertIn("line 2", err)
        self.assertEqual(out, "")
        self.assertFalse((self.workspace / DIR_A).exists())
        self.assertFalse(self.staging.exists())

    def test_main_two_reports_are_merged(self):
        self.build_tar(self.good_entries())
        first = self.write_lcov(f"TN:\nSF:{A_TS}\nDA:1,1\nend_of_record\n", "one")
        second = self.write_lcov(f"TN:\nSF:{B_TS}\nDA:2,1\nend_of_record\n", "two")
        args = self.cli_args(**{"--lcov": [first, second]})
        code, err, out = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_OK, err)
        self.assertIn("2 source files", out)
        written = Path(args[args.index("--lcov-out") + 1]).read_text(encoding="utf-8")
        self.assertEqual(written, f"SF:{A_TS}\nDA:1,1\nend_of_record\nSF:{B_TS}\nDA:2,1\nend_of_record\n")

    def test_main_refuses_lcov_link(self):
        self.build_tar(self.good_entries())
        args = self.cli_args()
        target = Path(args[args.index("--lcov") + 1])
        link = target.with_name("link.info")
        target.rename(target.with_name("real.info"))
        link.symlink_to(target.with_name("real.info"))
        args[args.index("--lcov") + 1] = str(link)
        code, err, _ = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("not a regular file", err)
        self.assertFalse((self.workspace / DIR_A).exists())

    def test_main_node_service_report_is_merged_after_the_client_records(self):
        self.build_tar(self.good_entries())
        self.make_node_sources()
        node = self.write_lcov(f"TN:\nSF:{NODE_TS}\nDA:1,2\nend_of_record\n", "node")
        args = self.cli_args(**{"--node-service-lcov": [node]})
        code, err, out = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_OK, err)
        self.assertIn("validated lcov coverage report: 3 source files", out)
        written = Path(args[args.index("--lcov-out") + 1]).read_text(encoding="utf-8")
        self.assertEqual(written, CANONICAL + f"SF:{NODE_TS}\nDA:1,2\nend_of_record\n")

    def test_main_refuses_node_service_lcov_link(self):
        self.build_tar(self.good_entries())
        self.make_node_sources()
        real = Path(self.write_lcov(f"TN:\nSF:{NODE_TS}\nDA:1,2\nend_of_record\n", "node"))
        link = real.with_name("link.info")
        link.symlink_to(real)
        code, err, _ = self.run_main(self.cli_args(**{"--node-service-lcov": [link]}), self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("--node-service-lcov", err)
        self.assertIn("not a regular file", err)
        self.assertFalse((self.workspace / DIR_A).exists())

    def test_main_refuses_report_filed_under_the_wrong_flag(self):
        self.build_tar(self.good_entries())
        self.make_node_sources()
        node = self.write_lcov(f"TN:\nSF:{NODE_TS}\nDA:1,2\nend_of_record\n", "node")
        for overrides in (
            {"--node-service-lcov": [self.write_lcov(GOOD_LCOV, "client")]},
            {"--lcov": [node]},
        ):
            with self.subTest(flags=list(overrides)):
                code, err, out = self.run_main(self.cli_args(**overrides), self.cli_env())
                self.assertEqual(code, ex.EXIT_FAILURE)
                self.assertIn("not an allowed source path", err)
                self.assertEqual(out, "")
                self.assertFalse((self.workspace / DIR_A).exists())

    def test_main_refuses_dangling_lcov_out_link(self):
        self.build_tar(self.good_entries())
        args = self.cli_args()
        out = Path(args[args.index("--lcov-out") + 1])
        victim = out.with_name("victim.info")
        out.symlink_to(victim)
        code, err, _ = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("exists", err)
        self.assertFalse(victim.exists())



    def test_main_refuses_jacoco_link(self):
        self.build_tar(self.good_entries())
        args = self.cli_args()
        target = Path(args[args.index("--jacoco") + 1])
        link = target.with_name("link.xml")
        link.symlink_to(target)
        args[args.index("--jacoco") + 1] = str(link)
        code, err, _ = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("JacocoReportError", err)
        self.assertIn("not a regular file", err)
        self.assertFalse((self.workspace / DIR_A).exists())

    def test_main_refuses_dangling_jacoco_out_link(self):
        self.build_tar(self.good_entries())
        args = self.cli_args()
        out = Path(args[args.index("--jacoco-out") + 1])
        victim = out.with_name("victim.xml")
        out.symlink_to(victim)
        code, err, _ = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("exists", err)
        self.assertFalse(victim.exists())
        self.assertFalse((self.workspace / DIR_A).exists())

    def qb_report(self, package):
        inner = JACOCO_GROUP.replace(
            "</package>",
            '<sourcefile name="QB.java"><line nr="2" mi="0" ci="1" mb="0" cb="0"/></sourcefile></package>',
            1,
        )
        return self.write_jacoco(jacoco_xml(inner), f"jacoco-{package}")

    def test_main_order_generated_source_needs_the_placed_tar(self):
        """The generated Q*.java exists only in the tar, so the report is checked after placement."""
        self.build_tar(self.good_entries() + [(f"{DIR_A}/generated-sources/org/lowcoder/QB.java", "file", b"1\n2\n")])
        args = self.cli_args(**{"--jacoco": self.qb_report("org")})
        self.make_java()
        code, err, out = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_OK, err)
        self.assertEqual(out.splitlines()[-1], "validated JaCoCo report: 2 source files")
        written = Path(args[args.index("--jacoco-out") + 1]).read_text(encoding="utf-8")
        self.assertIn('<sourcefile name="QB.java">', written)

    def test_main_bad_jacoco_report_is_refused_without_output(self):
        self.build_tar(self.good_entries() + [(f"{DIR_A}/generated-sources/other/QB.java", "file", b"1\n2\n")])
        args = self.cli_args(**{"--jacoco": self.qb_report("org")})
        self.make_java()
        code, err, out = self.run_main(args, self.cli_env())
        self.assertEqual(code, ex.EXIT_FAILURE)
        self.assertIn("JacocoReportError", err)
        self.assertIn("QB.java", err)
        self.assertFalse(Path(args[args.index("--jacoco-out") + 1]).exists())
        self.assertNotIn("validated JaCoCo", out)


class LcovTest(Base):
    """validate_lcov: the report is untrusted data; every refusal is a CoverageReportError."""

    def setUp(self):
        super().setUp()
        self.make_sources()
        self.out = self.output_path()

    def validate(self, text, paths=None, **limits):
        paths = paths if paths is not None else [self.write_lcov(text)]
        return ex.validate_lcov(paths, str(self.workspace), self.out, **limits)

    def refuse(self, text, expect=None, paths=None, **limits):
        """The report is refused, with `expect` in the message, and nothing is left behind."""
        with self.assertRaises(ex.CoverageReportError) as raised:
            self.validate(text, paths, **limits)
        message = str(raised.exception)
        if expect is not None:
            self.assertIn(expect, message)
        self.assertEqual(os.listdir(os.path.dirname(self.out)), [], "output or temporary file left")
        return message

    def rec(self, path=A_TS, *lines):
        return "".join([f"TN:\nSF:{path}\n", *[f"{item}\n" for item in lines], "end_of_record\n"])

    # -- the happy path and the canonical copy
    def test_happy_path_writes_canonical_copy(self):
        self.assertEqual(self.validate(GOOD_LCOV), 2)
        self.assertEqual(Path(self.out).read_text(encoding="utf-8"), CANONICAL)
        self.assertEqual(os.listdir(os.path.dirname(self.out)), ["canonical.info"])

    def test_real_report_sample(self):
        # Three records copied verbatim from the report jest wrote in CI run 49525860848
        # (client/lcov.info, 1382 records): one without line data, two with functions and branches.
        core = "client/packages/lowcoder-core/src"
        sample = (
            f"TN:\nSF:{core}/index.ts\nFNF:0\nFNH:0\nLF:0\nLH:0\nBRF:0\nBRH:0\nend_of_record\n"
            f"TN:\nSF:{core}/baseComps/comp.tsx\n"
            + "".join(f"FN:{n},(anonymous_{i})\n" for i, n in enumerate((52, 53, 66, 73, 77, 81, 89)))
            + "FNF:7\nFNH:0\n"
            + "".join(f"FNDA:0,(anonymous_{i})\n" for i in range(7))
            + "".join(f"DA:{n},0\n" for n in (53, 67, 74, 78, 82, 91))
            + "LF:6\nLH:0\nBRDA:53,0,0,0\nBRDA:53,0,1,0\nBRF:2\nBRH:0\nend_of_record\n"
            f"TN:\nSF:{core}/eval/types/valueAndMsg.tsx\n"
            "FN:13,(anonymous_0)\nFN:20,(anonymous_1)\nFN:24,(anonymous_2)\nFNF:3\nFNH:1\n"
            "FNDA:271,(anonymous_0)\nFNDA:0,(anonymous_1)\nFNDA:0,(anonymous_2)\n"
            "DA:14,271\nDA:15,271\nDA:16,271\nDA:17,271\nDA:21,0\nDA:25,0\nLF:6\nLH:4\n"
            "BRDA:24,0,0,0\nBRDA:25,1,0,0\nBRDA:25,1,1,0\nBRDA:25,2,0,0\nBRDA:25,2,1,0\nBRF:5\nBRH:0\n"
            "end_of_record\n"
        )
        directory = self.workspace / core
        (directory / "baseComps").mkdir(parents=True)
        (directory / "eval" / "types").mkdir(parents=True)
        (directory / "index.ts").write_text("\n", encoding="utf-8")
        (directory / "baseComps" / "comp.tsx").write_text("\n" * 100, encoding="utf-8")
        (directory / "eval" / "types" / "valueAndMsg.tsx").write_text("\n" * 30, encoding="utf-8")
        self.assertEqual(self.validate(sample), 3)

    # -- the client and the node-service allowlists
    def validate_filed(self, client_text, node_text):
        paths = [self.write_lcov(client_text, "client")]
        node = [self.write_lcov(node_text, "node")]
        return ex.validate_lcov(paths, str(self.workspace), self.out, node_service_paths=node)

    def test_node_service_report_is_merged_after_the_client_records(self):
        self.make_node_sources()
        node_text = self.rec(NODE_TS, "DA:1,2")
        self.assertEqual(self.validate_filed(GOOD_LCOV, node_text), 3)
        self.assertEqual(
            Path(self.out).read_text(encoding="utf-8"), CANONICAL + f"SF:{NODE_TS}\nDA:1,2\nend_of_record\n"
        )

    def test_client_report_filed_as_node_service_is_refused(self):
        # A valid client report first, so the refusal can only come from the node-service list.
        self.make_node_sources()
        self.make_sources(**{"c.ts": "1\n"})
        with self.assertRaises(ex.CoverageReportError) as raised:
            self.validate_filed(self.rec(f"{SRC}/c.ts", "DA:1,1"), GOOD_LCOV)
        self.assertIn("not an allowed source path", str(raised.exception))
        self.assertIn(A_TS, str(raised.exception))
        self.assertEqual(os.listdir(os.path.dirname(self.out)), [])

    def test_node_service_report_filed_as_client_is_refused(self):
        self.make_node_sources()
        self.refuse(self.rec(NODE_TS, "DA:1,1"), "not an allowed source path")

    def test_node_service_declaration_file_is_refused(self):
        self.make_node_sources(**{"global.d.ts": "1\n2\n"})
        with self.assertRaises(ex.CoverageReportError) as raised:
            self.validate_filed(GOOD_LCOV, self.rec(NODE_DTS, "DA:1,1"))
        self.assertIn("not an allowed source path", str(raised.exception))
        self.assertEqual(os.listdir(os.path.dirname(self.out)), [])

    def test_duplicate_sf_across_client_and_node_service_is_refused(self):
        # The node-service patterns are widened to accept the client source, so the duplicate
        # check (not the pattern check) is what refuses the second filing: one shared tracker.
        from unittest import mock

        self.make_sources()
        widened = ex.LCOV_SOURCE_RES + ex.NODE_SERVICE_SOURCE_RES
        with mock.patch.object(ex, "NODE_SERVICE_SOURCE_RES", widened):
            with self.assertRaises(ex.CoverageReportError) as raised:
                self.validate_filed(self.rec(A_TS, "DA:1,1"), self.rec(A_TS, "DA:1,1"))
        self.assertIn("SF path appears twice", str(raised.exception))
        self.assertEqual(os.listdir(os.path.dirname(self.out)), [])

    def test_node_service_report_gets_the_file_checks(self):
        """Rule 1 spans both lists: an empty, oversized or crowded node-service report is refused."""
        self.make_node_sources(**{"a_long_named_source_file.ts": "1\n"})
        good = self.rec(f"{NODE_SRC}/a_long_named_source_file.ts", "DA:1,1")
        self.make_sources(**{"c.ts": "1\n"})
        small_client = self.rec(f"{SRC}/c.ts", "DA:1,1")
        self.assertLess(len(small_client), len(good))
        client = [self.write_lcov(small_client, "client")]

        def validate(node, **limits):
            return ex.validate_lcov(client, str(self.workspace), self.out, node_service_paths=node, **limits)

        cases = {
            "empty": ([self.write_lcov("", "node-empty")], {}, "empty report"),
            # Only the node-service report is over the per-file limit: the client one passes it.
            "over the size limit": ([self.write_lcov(good, "node-big")], {"max_bytes": len(good) - 1}, "node-big"),
            "over the total budget": (
                [self.write_lcov(good, "node-total")],
                {"max_total_bytes": len(small_client) + len(good) - 1},
                "together",
            ),
        }
        for label, (node, limits, expect) in cases.items():
            with self.subTest(case=label):
                with self.assertRaises(ex.CoverageReportError) as raised:
                    validate(node, **limits)
                self.assertIn(expect, str(raised.exception))
                self.assertFalse(os.path.lexists(self.out))
        crowded = self.write_lcov(good, "node-crowded")
        Path(crowded).with_name("extra.txt").write_text("x", encoding="utf-8")
        with self.subTest(case="unlisted entry beside the report"):
            with self.assertRaises(ex.CoverageReportError) as raised:
                validate([crowded])
            self.assertIn("unexpected entry", str(raised.exception))

    def test_sdk_bundle_script_is_a_client_source(self):
        directory = self.workspace / "client/packages/lowcoder-sdk-webpack-bundle/scripts"
        directory.mkdir(parents=True)
        (directory / "x.cjs").write_text("1\n2\n", encoding="utf-8")
        self.assertEqual(self.validate(self.rec(SDK_CJS, "DA:1,1")), 1)

    # -- messages carry no raw control characters from the artifact
    def test_message_escapes_control_characters(self):
        report = self.write_lcov(GOOD_LCOV)
        Path(report).with_name("evil\n::error::x").write_text("x", encoding="utf-8")
        message = self.refuse(None, "unexpected entry", paths=[report])
        self.assertNotIn("\n", message)
        self.assertIn("evil\\n", message)

    def test_message_breaks_workflow_command_markers(self):
        report = self.write_lcov(GOOD_LCOV)
        Path(report).with_name("a::error::x :::y ::::z ##[error]y").write_text("x", encoding="utf-8")
        message = self.refuse(None, "unexpected entry", paths=[report])
        self.assertNotIn("::", message)
        self.assertNotIn("##[", message)

    def test_source_error_names_the_report_line(self):
        from unittest import mock

        with mock.patch.object(ex, "MAX_SOURCE_BYTES", 2):
            message = self.refuse(GOOD_LCOV, "is larger than")
        self.assertIn("lcov.info line 2", message)

    def test_unterminated_record_names_its_first_line(self):
        message = self.refuse(f"TN:\nSF:{A_TS}\nDA:1,1\n", "not terminated")
        self.assertIn("line 2", message)

    def test_write_failure_is_a_report_error(self):
        from unittest import mock

        with mock.patch.object(ex.os, "link", side_effect=OSError(28, "No space left on device")):
            self.refuse(GOOD_LCOV, "No space left")
        with mock.patch.object(ex, "_validate_one_report", side_effect=OSError(5, "Input/output error")):
            self.refuse(GOOD_LCOV, "Input/output error")

    # -- rule 1: presence and size
    def test_missing_report(self):
        self.refuse(None, "cannot read", paths=[str(self.tmp / "none" / "lcov.info")])

    def test_empty_report(self):
        self.refuse("", "empty report")

    def test_size_limit(self):
        self.refuse(GOOD_LCOV, "limit is 10", max_bytes=10)

    def test_total_budget(self):
        first = self.write_lcov(GOOD_LCOV, "one")
        second = self.write_lcov(GOOD_LCOV.replace(A_TS, f"{SRC}/c.ts"), "two")
        self.refuse(None, "together", paths=[first, second], max_total_bytes=len(GOOD_LCOV) + 1)

    def test_artifact_dir_extra_entry(self):
        for what in ("file", "directory", "link"):
            with self.subTest(what=what):
                report = self.write_lcov(GOOD_LCOV, f"dir-{what}")
                extra = Path(report).parent / "extra"
                if what == "file":
                    extra.write_text("x")
                elif what == "directory":
                    extra.mkdir()
                else:
                    os.symlink(report, extra)
                self.refuse(None, "unexpected entry", paths=[report])

    def test_report_is_a_link(self):
        real = self.write_lcov(GOOD_LCOV, "real")
        folder = self.tmp / "linked"
        folder.mkdir()
        os.symlink(real, folder / "lcov.info")
        self.refuse(None, "not a regular file", paths=[str(folder / "lcov.info")])

    # -- rule 2: text
    def test_not_utf8(self):
        message = self.refuse(b"TN:\nSF:\xff\n", "UTF-8")
        self.assertIn("line 2", message)

    def test_carriage_return(self):
        self.refuse(GOOD_LCOV.replace("\n", "\r\n"), "carriage return")

    def test_no_final_newline(self):
        self.refuse(GOOD_LCOV.rstrip("\n"), "newline")

    def test_non_ascii_digit(self):
        message = self.refuse(self.rec(A_TS, "DA:\u0661,1"), "unknown line")
        self.assertIn("line 3", message)

    def test_line_too_long(self):
        message = self.refuse(self.rec(A_TS, "FN:1," + "x" * 4097), "longer than 4096")
        self.assertIn("line 3", message)

    def test_line_of_exactly_the_limit_is_accepted(self):
        self.assertEqual(self.validate(self.rec(A_TS, "DA:1,1", "FN:1," + "x" * (4096 - 5))), 1)

    def test_line_count_limit(self):
        self.refuse(GOOD_LCOV, "more than 3 lines", max_lines=3)

    def test_long_unknown_line_is_quoted_cut(self):
        message = self.refuse(self.rec(A_TS, "XX:" + "y" * 3000), "unknown line")
        self.assertLess(len(message), ex.MAX_ECHO + 120)

    # -- rule 3 and 4: grammar and structure
    def test_unknown_line(self):
        message = self.refuse("TN:\nXX:1\n", "unknown line")
        self.assertIn("line 2", message)

    def test_da_outside_record(self):
        self.refuse("TN:\nDA:1,1\n", "outside a record")

    def test_nested_sf(self):
        self.refuse(f"SF:{A_TS}\nSF:{B_TS}\nend_of_record\n", "inside an open record")

    def test_unterminated_record(self):
        self.refuse(f"TN:\nSF:{A_TS}\nDA:1,1\n", "not terminated")

    def test_no_records(self):
        self.refuse("TN:\n", "no records")

    def test_end_of_record_outside_record(self):
        self.refuse("end_of_record\n", "outside a record")

    def test_duplicate_sf(self):
        self.refuse(self.rec(A_TS, "DA:1,1") + self.rec(A_TS, "DA:2,1"), "twice")

    def test_record_limit(self):
        self.refuse(GOOD_LCOV, "more than 1 records", max_records=1)

    def fresh_output(self, name):
        folder = self.tmp / name
        folder.mkdir()
        self.out = str(folder / "canonical.info")

    def test_tn_placement(self):
        node_style = f"TN:\nSF:{A_TS}\nDA:1,1\nend_of_record\nSF:{B_TS}\nDA:1,1\nend_of_record\n"
        # one TN: before every record (jest) and one TN: at the top (node's runner) are both fine
        self.fresh_output("jest")
        self.assertEqual(self.validate(GOOD_LCOV), 2)
        self.fresh_output("node")
        self.assertEqual(self.validate(node_style), 2)
        # a TN: inside a record is not
        self.fresh_output("inside")
        self.refuse(f"SF:{A_TS}\nTN:\nDA:1,1\nend_of_record\n", "TN line inside a record")

    def test_bad_numbers(self):
        for bad in ["DA:0,1", "DA:x,1", "DA:1,1,abc", "BRDA:1,0,0,y", "DA:1,1234567890", "DA:1", "DA:-1,1"]:
            with self.subTest(line=bad):
                self.refuse(self.rec(A_TS, bad), None)

    def test_da_beyond_end_of_file(self):
        message = self.refuse(self.rec(A_TS, "DA:4,1", "BRDA:1,0,0,1"), "beyond the end")
        self.assertIn("(3 lines)", message)

    def test_brda_beyond_end_of_file(self):
        self.refuse(self.rec(A_TS, "DA:1,1", "BRDA:4,0,0,1"), "beyond the end")

    def test_last_line_is_in_range(self):
        self.assertEqual(self.validate(self.rec(A_TS, "DA:3,1")), 1)

    # -- rule 5: line data, per report
    def test_no_line_data(self):
        self.refuse(self.rec(A_TS), "no line data")

    def test_brda_only_is_no_line_data(self):
        self.refuse(self.rec(A_TS, "BRDA:1,0,0,1"), "no line data")

    def test_record_without_da_accepted(self):
        self.assertEqual(self.validate(self.rec(A_TS) + self.rec(B_TS, "DA:1,1")), 2)
        self.assertIn(f"SF:{A_TS}\nend_of_record\n", Path(self.out).read_text(encoding="utf-8"))

    def test_all_hits_zero_is_valid(self):
        self.assertEqual(self.validate(self.rec(A_TS, "DA:1,0", "DA:2,0")), 1)

    def test_second_report_without_da(self):
        first = self.write_lcov(self.rec(A_TS, "DA:1,1"), "one")
        second = self.write_lcov(self.rec(B_TS), "two")
        self.refuse(None, "no line data", paths=[first, second])

    def test_two_reports_merge(self):
        first = self.write_lcov(self.rec(A_TS, "DA:1,1"), "one")
        second = self.write_lcov(self.rec(B_TS, "DA:2,1"), "two")
        self.assertEqual(self.validate(None, paths=[first, second]), 2)
        self.assertEqual(
            Path(self.out).read_text(encoding="utf-8"),
            f"SF:{A_TS}\nDA:1,1\nend_of_record\nSF:{B_TS}\nDA:2,1\nend_of_record\n",
        )

    def test_same_path_in_two_reports(self):
        first = self.write_lcov(self.rec(A_TS, "DA:1,1"), "one")
        second = self.write_lcov(self.rec(A_TS, "DA:2,1"), "two")
        self.refuse(None, "twice", paths=[first, second])

    # -- rule 4: source line count
    def test_source_line_count(self):
        directory = self.workspace / SRC
        (directory / "crlf.ts").write_bytes(b"1\r\n2\r\n")
        (directory / "open.ts").write_bytes(b"1\n2")
        self.assertEqual(ex._count_lines(str(directory / "crlf.ts")), 2)
        self.assertEqual(ex._count_lines(str(directory / "open.ts")), 2)
        self.assertEqual(ex._count_lines(str(directory / "a.ts")), 3)

    def test_source_over_limit_and_unreadable(self):
        big = self.workspace / SRC / "big.ts"
        big.write_text("x\n" * 10)
        original = ex.MAX_SOURCE_BYTES
        ex.MAX_SOURCE_BYTES = 5
        try:
            with self.assertRaises(ex.CoverageReportError):
                ex._count_lines(str(big))
        finally:
            ex.MAX_SOURCE_BYTES = original
        with self.assertRaises(ex.CoverageReportError):
            ex._count_lines(str(self.workspace / SRC))  # a directory cannot be read as a file

    # -- rule 6: paths
    def test_path_shapes(self):
        for bad in [
            "/abs/x.ts",
            "client/../x.ts",
            "client/packages/a//b.ts",
            "packages/lowcoder/src/a.ts",
            f"{SRC}/a.svg",
            "client/packages/lowcoder/test/a.ts",
            f"{SRC}/a\x00.ts",
            f"{SRC}\\a.ts",
        ]:
            with self.subTest(path=bad):
                self.refuse(self.rec(bad, "DA:1,1"), None)

    def test_comps_and_sdk_paths(self):
        """The comps package follows the client pattern; the SDK bundle has its own scripts/src pattern."""
        sdk = "client/packages/lowcoder-sdk-webpack-bundle"
        paths = [
            "client/packages/lowcoder-comps/src/comps/chartComp/chartComp.tsx",
            f"{sdk}/scripts/check-stable-release.cjs",
            f"{sdk}/src/dev-utils/buildVars.cjs",
            f"{sdk}/src/loader.js",
        ]
        for path in paths:
            target = self.workspace / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("1\n", encoding="utf-8")
        report = "".join(self.rec(path, "DA:1,1") for path in paths)
        self.assertEqual(self.validate(report), len(paths))

    def test_sdk_paths_outside_scripts_and_src(self):
        sdk = "client/packages/lowcoder-sdk-webpack-bundle"
        for bad in [
            f"{sdk}/test/a.cjs",
            f"{sdk}/node_modules/x/index.js",
            f"{sdk}/scripts/a.ts",
            f"{sdk}/src/a.mjs",
            f"{sdk}/scripts/../a.cjs",
            f"{sdk}/a.cjs",
        ]:
            target = self.workspace / bad
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("1\n", encoding="utf-8")
            with self.subTest(path=bad):
                self.refuse(self.rec(bad, "DA:1,1"), "not an allowed source path")

    def test_path_segments_below_src(self):
        long_component = "c" * 300
        for bad in [f"{SRC}/./a.ts", f"{SRC}/x/../a.ts", f"{SRC}//a.ts", f"{SRC}/{long_component}.ts"]:
            with self.subTest(path=bad[:60]):
                message = self.refuse(self.rec(bad, "DA:1,1"), "not an allowed source path")
                self.assertLess(len(message), ex.MAX_ECHO + 150)

    def test_test_paths(self):
        for name in ["__tests__/a.ts", "a.test.ts", "a.spec.tsx", "__mocks__/m.ts", "a.test.helpers.ts", "a.test.helpers.tsx"]:
            with self.subTest(name=name):
                target = self.workspace / SRC / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("1\n")
                self.refuse(self.rec(f"{SRC}/{name}", "DA:1,1"), "not an allowed source path")

    def test_path_resolves_to_no_file(self):
        message = self.refuse(self.rec(f"{SRC}/missing.ts", "DA:1,1"), "resolves to no file")
        self.assertIn("missing.ts", message)

    def test_path_is_symlink(self):
        os.symlink(self.workspace / A_TS, self.workspace / SRC / "link.ts")
        self.refuse(self.rec(f"{SRC}/link.ts", "DA:1,1"), "resolves to no file")

    def test_ancestor_is_symlink(self):
        elsewhere = self.tmp / "elsewhere" / "src"
        elsewhere.mkdir(parents=True)
        (elsewhere / "a.ts").write_text("1\n")
        (self.workspace / "client/packages/other").mkdir(parents=True)
        os.symlink(elsewhere, self.workspace / "client/packages/other/src")
        self.refuse(self.rec("client/packages/other/src/a.ts", "DA:1,1"), "resolves to no file")

    # -- rule 7: output
    def test_output_must_not_exist(self):
        Path(self.out).write_bytes(b"known bytes")
        with self.assertRaises(ex.CoverageReportError):
            self.validate(GOOD_LCOV)
        self.assertEqual(Path(self.out).read_bytes(), b"known bytes")
        self.assertEqual(os.listdir(os.path.dirname(self.out)), ["canonical.info"], "temporary file left")

    def test_output_directory_missing(self):
        self.out = str(self.tmp / "no-such-dir" / "out.info")
        with self.assertRaises(ex.CoverageReportError):
            self.validate(GOOD_LCOV)


class JacocoTest(Base):
    """validate_jacoco: the report is untrusted data; every refusal is a JacocoReportError."""

    GENERATED = f"{MODULE}/target/generated-sources/org/lowcoder"

    def setUp(self):
        super().setUp()
        self.make_java()
        self.out = self.jacoco_output_path()

    def validate(self, data=None, report=None, **limits):
        report = report or self.write_jacoco(jacoco_xml() if data is None else data)
        return ex.validate_jacoco(report, str(self.workspace), ALLOWED, self.out, **limits)

    def refuse(self, data=None, expect=None, report=None, **limits):
        """The report is refused, with `expect` in the message; one bounded line; nothing is left."""
        with self.assertRaises(ex.JacocoReportError) as raised:
            self.validate(data, report, **limits)
        message = str(raised.exception)
        if expect is not None:
            self.assertIn(expect, message)
        self.assertNotIn("\n", message)
        self.assertLessEqual(len(message), 2 * ex.MAX_ECHO + 100)
        self.assertFalse(os.path.lexists(self.out), "output left")
        self.assertEqual(os.listdir(os.path.dirname(self.out)), [], "temporary file left")
        return message

    @staticmethod
    def package(body, name="org/lowcoder"):
        return f'<group name="lowcoder-domain"><package name="{name}">{body}</package></group>'

    def lines_in(self, name="A.java", package="org/lowcoder", lines='<line nr="1" mi="0" ci="1" mb="0" cb="0"/>'):
        return self.package(f'<sourcefile name="{name}">{lines}</sourcefile>', package)

    # -- the happy path and the canonical copy
    def test_happy_path_writes_canonical_copy(self):
        self.make_java(self.GENERATED, "QB.java", "1\n2\n")
        inner = JACOCO_GROUP.replace(
            "</package>",
            '<sourcefile name="QB.java"><line nr="2" mi="0" ci="1" mb="0" cb="0"/></sourcefile></package>',
            1,
        )
        self.assertEqual(self.validate(jacoco_xml(inner)), 2)
        root = ET.parse(self.out).getroot()
        self.assertEqual((root.tag, root.get("name")), ("report", ex.JACOCO_OUTPUT_NAME))
        self.assertEqual({e.tag for e in root.iter()}, {"report", "group", "package", "sourcefile", "line"})
        files = {s.get("name"): [dict(line.attrib) for line in s] for s in root.iter("sourcefile")}
        self.assertEqual(list(files), ["A.java", "QB.java"])
        self.assertEqual(files["A.java"][1], {"nr": "2", "mi": "1", "ci": "2", "mb": "1", "cb": "1"})
        self.assertEqual(root.find("group").get("name"), "lowcoder-domain")
        self.assertEqual(root.find("group/package").get("name"), "org/lowcoder")
        self.assertNotIn("lowcoder-test", Path(self.out).read_text(encoding="utf-8"))

    # -- rule 1
    def test_missing(self):
        self.refuse(report=str(self.tmp / "none.xml"))

    def test_empty(self):
        self.refuse(b"", "empty report")

    def test_size_limit(self):
        self.refuse(None, "limit is 10", max_bytes=10)

    def test_report_is_link(self):
        real = self.write_jacoco(jacoco_xml(), "real")
        link = self.tmp / "link.xml"
        link.symlink_to(real)
        self.refuse(report=str(link), expect="not a regular file")

    # -- rules 2 and 3: the prolog, and what may appear in the document
    def test_prolog(self):
        self.assertEqual(self.validate(jacoco_xml(prolog="")), 1)
        os.unlink(self.out)
        self.assertEqual(self.validate(jacoco_xml(prolog=ex.JACOCO_DECLARATION.decode() + "\n")), 1)
        os.unlink(self.out)
        self.assertEqual(self.validate(jacoco_xml(prolog=JACOCO_PROLOG + "\n")), 1)
        os.unlink(self.out)
        cases = {
            "bom": b"\xef\xbb\xbf" + jacoco_xml(),
            "latin1": jacoco_xml(prolog='<?xml version="1.0" encoding="ISO-8859-1"?>'),
            "internal subset": jacoco_xml(
                prolog=JACOCO_PROLOG.replace('"report.dtd">', '"report.dtd" [<!ENTITY a "b">]>')
            ),
            "system": jacoco_xml(prolog='<!DOCTYPE report SYSTEM "x.dtd">'),
            "entity": jacoco_xml(prolog='<!ENTITY a "b">'),
            "pi": jacoco_xml(prolog=JACOCO_PROLOG + "<?x y?>"),
            "comment": jacoco_xml(prolog=JACOCO_PROLOG + "<!-- c -->"),
            "other root": b"<other/>",
            "no root": ex.JACOCO_DECLARATION,
            "space before doctype": jacoco_xml(prolog=JACOCO_PROLOG.replace("?><!DOCTYPE", "?>\n<!DOCTYPE")),
            "doctype twice": jacoco_xml(prolog=JACOCO_PROLOG + ex.JACOCO_DOCTYPE.decode()),
        }
        for label, data in cases.items():
            with self.subTest(label=label):
                self.refuse(data)

    def test_inside_root(self):
        group = JACOCO_GROUP
        cases = {
            "pi": jacoco_xml("<?x y?>" + group),
            "comment": jacoco_xml("<!-- c -->" + group),
            "text": jacoco_xml("text" + group),
            "entity reference": jacoco_xml("&a;" + group),
            "doctype": jacoco_xml("<!DOCTYPE x>" + group),
            "default namespace": jacoco_xml(group).replace(b"<report ", b'<report xmlns="x" ', 1),
            "prefixed namespace": jacoco_xml(group).replace(b"<report ", b'<report xmlns:j="x" ', 1),
            "prefixed attribute": jacoco_xml(group.replace("<group ", '<group j:x="1" ', 1)),
            "prefixed tag": jacoco_xml("<j:group/>"),
        }
        for label, data in cases.items():
            with self.subTest(label=label):
                self.refuse(data)

    def test_limits(self):
        root = ET.fromstring(jacoco_xml(prolog=""))
        elements = sum(1 for _ in root.iter())
        longest = max(len(v) for e in root.iter() for v in e.attrib.values())
        attrs = max(len(e.attrib) for e in root.iter())
        cases = [
            ("max_elements", elements, "elements"),
            ("max_depth", 6, "nested deeper"),
            ("max_attrs", attrs, "attributes"),
            ("max_value", longest, "longer than"),
            ("max_line_instructions", 3, "instructions"),
            ("max_line_branches", 1, "branches"),
        ]
        for name, at_limit, message in cases:
            with self.subTest(limit=name, at="limit"):
                self.validate(**{name: at_limit})
                os.unlink(self.out)
            with self.subTest(limit=name, at="one past"):
                self.refuse(None, message, **{name: at_limit - 1})

    def test_not_xml(self):
        self.refuse(b"not xml")

    def test_truncated(self):
        data = jacoco_xml()
        self.refuse(data[: len(data) // 2])

    def test_unknown_tag(self):
        self.refuse(jacoco_xml("<script/>"), "unknown element")

    def test_misplaced_tags(self):
        cases = {
            "line under package": self.package('<line nr="1" mi="0" ci="1" mb="0" cb="0"/>'),
            "group in group": '<group name="lowcoder-domain"><group name="lowcoder-domain"/></group>',
            "report in group": '<group name="lowcoder-domain"><report/></group>',
            "method in package": self.package("<method/>"),
            "package in report": '<package name="org/lowcoder"/>',
        }
        for label, inner in cases.items():
            with self.subTest(label=label):
                self.refuse(jacoco_xml(inner), "not allowed")

    # -- rule 4
    def test_unknown_group(self):
        self.refuse(jacoco_xml(JACOCO_GROUP.replace("lowcoder-domain", "nowhere", 1)), "not the module")

    def test_duplicate_group(self):
        self.refuse(jacoco_xml(JACOCO_GROUP + '<group name="lowcoder-domain"/>'), "group appears twice")

    # -- rule 5
    def test_bad_names(self):
        cases = {
            "package ..": (self.package("", "../x"), "not a package name"),
            "package //": (self.package("", "a//b"), "not a package name"),
            "sourcefile kt": (self.lines_in("A.kt"), "not a Java source file name"),
            "sourcefile ..": (self.lines_in("../A.java"), "not a Java source file name"),
        }
        for label, (inner, message) in cases.items():
            with self.subTest(label=label):
                self.refuse(jacoco_xml(inner), message)

    # -- rule 6
    def test_bad_line_attributes(self):
        good = 'nr="1" mi="0" ci="1" mb="0" cb="0"'
        cases = {
            "nr 0": good.replace('nr="1"', 'nr="0"'),
            "mi negative": good.replace('mi="0"', 'mi="-1"'),
            "ci letter": good.replace('ci="1"', 'ci="x"'),
            "ci arabic digit": good.replace('ci="1"', 'ci="١"'),
            "ten digits": good.replace('mb="0"', 'mb="0123456789"'),
            "extra attribute": good + ' x="1"',
            "missing attribute": 'nr="1" mi="0" ci="1" mb="0"',
        }
        for label, attributes in cases.items():
            with self.subTest(label=label):
                self.refuse(jacoco_xml(self.lines_in(lines=f"<line {attributes}/>")))

    def test_line_beyond_end(self):
        data = jacoco_xml(self.lines_in(lines='<line nr="4" mi="0" ci="1" mb="0" cb="0"/>'))
        self.refuse(data, "beyond the end")

    def test_duplicate_line(self):
        line = '<line nr="1" mi="0" ci="1" mb="0" cb="0"/>'
        self.refuse(jacoco_xml(self.lines_in(lines=line + line)), "appears twice")

    def test_duplicate_sourcefile(self):
        sourcefile = '<sourcefile name="A.java"><line nr="1" mi="0" ci="1" mb="0" cb="0"/></sourcefile>'
        self.refuse(jacoco_xml(self.package(sourcefile + sourcefile)), "source file appears twice")

    def test_source_too_large(self):
        with mock.patch.object(ex, "MAX_SOURCE_BYTES", 2):
            self.refuse(None, "is larger than")

    # -- rule 7
    def test_source_resolves_to_no_file(self):
        os.unlink(self.workspace / JAVA_DIR / "A.java")
        self.refuse(None, "resolves to no file")

    def test_source_is_symlink(self):
        path = self.workspace / JAVA_DIR / "A.java"
        os.unlink(path)
        other = self.workspace / "other.java"
        other.write_text("1\n2\n3\n", encoding="utf-8")
        path.symlink_to(other)
        self.refuse(None, "resolves to no file")

    def test_source_ancestor_is_symlink(self):
        elsewhere = self.tmp / "elsewhere"
        package_dir = self.workspace / JAVA_DIR
        os.rename(package_dir, elsewhere)
        package_dir.symlink_to(elsewhere)
        self.refuse(None, "resolves to no file")

    def test_generated_non_q_file(self):
        self.make_java(self.GENERATED, "B.java", "1\n")
        self.refuse(jacoco_xml(self.lines_in("B.java")), "resolves to no file")

    def test_generated_wrong_package(self):
        self.make_java(f"{MODULE}/target/generated-sources/other", "QB.java", "1\n")
        self.refuse(jacoco_xml(self.lines_in("QB.java")), "resolves to no file")

    # -- rule 8
    def test_no_jacoco_line_data(self):
        self.make_java(self.GENERATED, "QB.java", "1\n2\n")
        cases = {
            "no groups": jacoco_xml(""),
            "no lines": jacoco_xml(self.lines_in(lines="")),
            "only generated lines": jacoco_xml(self.lines_in("QB.java")),
        }
        for label, data in cases.items():
            with self.subTest(label=label):
                self.refuse(data, "report has no line data")

    def test_excluded_source(self):
        for package in ("__mocks__", "x/__tests__", "org/src/test"):
            with self.subTest(package=package):
                self.make_java(f"{MODULE}/src/main/java/{package}", "T.java", "1\n")
                self.refuse(jacoco_xml(self.lines_in("T.java", package)), "excluded from the analysis")
        with self.subTest(case="valid line plus excluded file"):
            self.make_java(f"{MODULE}/src/main/java/x/__tests__", "T.java", "1\n")
            inner = JACOCO_GROUP.replace(
                "</package>",
                '</package><package name="x/__tests__"><sourcefile name="T.java">'
                '<line nr="1" mi="0" ci="1" mb="0" cb="0"/></sourcefile></package>',
                1,
            )
            self.refuse(jacoco_xml(inner), "x/__tests__/T.java")
        for package in ("org/lowcoder/test", "org/mocks"):
            with self.subTest(package=package, accepted=True):
                self.make_java(f"{MODULE}/src/main/java/{package}", "T.java", "1\n")
                self.assertEqual(self.validate(jacoco_xml(self.lines_in("T.java", package))), 1)
                os.unlink(self.out)

    def test_hostile_diagnostics(self):
        name = "x&#10;::error::y##[error]z" + "z" * 300
        message = self.refuse(jacoco_xml(JACOCO_GROUP.replace("lowcoder-domain", name, 1)), "not the module")
        self.assertNotIn("::", message)
        self.assertNotIn("##[", message)
        self.assertTrue(message.endswith("..."))
        self.assertLessEqual(len(message.split(": ", 1)[1]), ex.MAX_ECHO + 3)
        self.refuse(jacoco_xml(JACOCO_GROUP.replace("lowcoder-domain", "z" * 5000, 1)), "longer than")
        self.assertLess(len(self.refuse(jacoco_xml("&bad;"))), 200)


class ConfinePathTest(Base):
    def test_inside_and_root_itself(self):
        inside = self.tmp / "a" / "b"
        self.assertEqual(ex.confine_path(str(inside), str(self.tmp), "x"), os.path.realpath(inside))
        self.assertEqual(ex.confine_path(str(self.tmp), str(self.tmp), "x"), os.path.realpath(self.tmp))

    def test_relative_dotdot_escape(self):
        with self.assertRaises(ex.PathConfinementError):
            ex.confine_path(str(self.tmp / "a" / ".." / ".." / "x"), str(self.tmp), "x")

    def test_partial_prefix_sibling_is_rejected(self):
        sibling = Path(str(self.tmp) + "-evil")
        with self.assertRaises(ex.PathConfinementError):
            ex.confine_path(str(sibling / "f"), str(self.tmp), "x")

    def test_symlink_escape_is_rejected(self):
        outside = tempfile.TemporaryDirectory()
        self.addCleanup(outside.cleanup)
        link = self.tmp / "link"
        os.symlink(outside.name, link)
        with self.assertRaises(ex.PathConfinementError):
            ex.confine_path(str(link / "f"), str(self.tmp), "x")

    def test_empty_root_is_rejected(self):
        with self.assertRaises(ex.PathConfinementError):
            ex.confine_path(str(self.tmp), "", "x")


if __name__ == "__main__":
    unittest.main(verbosity=2)
