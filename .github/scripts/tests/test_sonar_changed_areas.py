import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import sonar_changed_areas as ca  # noqa: E402

HEAD = "a" * 40
BASE_SHA = "b" * 40
MERGE_BASE = "c" * 40
J, C, N = ca.AREA_JAVA, ca.AREA_CLIENT, ca.AREA_NODE_SERVICE


class ChunkStream:
    """Binary stdout stub: returns the given chunks one per read, then EOF."""

    def __init__(self, chunks):
        self.chunks = list(chunks)
        self.closed = False

    def read(self, size=-1):
        return self.chunks.pop(0) if self.chunks else b""

    def close(self):
        self.closed = True


class EndlessStream:
    """Never-ending stdout of `docs/x` names; counts the bytes handed out."""

    def __init__(self):
        self.bytes_read = 0
        self.closed = False

    def read(self, size=-1):
        data = b"docs/x\0" * (size // 7 + 1)
        self.bytes_read += len(data)
        return data

    def close(self):
        self.closed = True


class BlockingStream:
    """stdout that blocks until the process is killed, like a stalled git."""

    def __init__(self, killed):
        self.killed = killed

    def read(self, size=-1):
        self.killed.wait(5)
        return b""

    def close(self):
        pass


class FakeProc:
    def __init__(self, stdout, returncode=0, killed=None):
        self.stdout = stdout
        self.returncode_final = returncode
        self.killed = killed or threading.Event()
        self.waited = False

    def kill(self):
        self.killed.set()

    def wait(self, timeout=None):
        self.waited = True
        return self.returncode_final


def make_popen(*procs):
    calls = []
    queue = list(procs)

    def popen(argv, **kwargs):
        calls.append((argv, kwargs))
        item = queue.pop(0)
        if isinstance(item, BaseException):
            raise item
        return item

    popen.calls = calls
    return popen


def names_proc(paths, returncode=0):
    return FakeProc(ChunkStream([b"".join(p.encode("utf-8", "surrogateescape") + b"\0" for p in paths)]), returncode)


def mb(sha=MERGE_BASE, returncode=0):
    """A finished `git merge-base --all` child that printed one merge base."""
    return FakeProc(ChunkStream([sha.encode() + b"\n"]), returncode)


def stubs(paths, returncode=0):
    """Popen stub for one successful merge-base and a diff listing `paths`."""
    return make_popen(mb(), names_proc(paths, returncode))


class ShaLinesStream(EndlessStream):
    """Endless stdout of SHA lines; counts the bytes handed out."""

    def read(self, size=-1):
        data = ((MERGE_BASE + "\n").encode() * (size // 41 + 1))[:size]
        self.bytes_read += len(data)
        return data


class PathMapTest(unittest.TestCase):
    def check(self, paths, expected):
        self.assertEqual(ca.areas_for_paths(paths), expected, f"paths={paths!r}")

    def test_single_area_paths(self):
        cases = {
            "java": (["server/api-service/lowcoder-server/src/main/java/A.java"], (J,)),
            "client": (["client/packages/lowcoder/src/a.tsx"], (C,)),
            "node-service": (["server/node-service/src/a.ts"], (N,)),
            "java sdk module": (["server/api-service/lowcoder-sdk/src/main/java/S.java"], (J,)),
            "java plugin": (["server/api-service/lowcoder-plugins/p/src/P.java"], (J,)),
            "root maven pom": (["server/api-service/pom.xml"], (J,)),
            "comps": (["client/packages/lowcoder-comps/src/x.tsx"], (C,)),
            "sdk bundle": (["client/packages/lowcoder-sdk-webpack-bundle/src/loader.js"], (C,)),
        }
        for name, (paths, expected) in cases.items():
            with self.subTest(name):
                self.check(paths, expected)

    def test_trusted_pipeline_files_select_every_area(self):
        for path in (
            ".github/workflows/sonarcloud-build.yml",
            ".github/workflows/sonarcloud.yml",
            "sonar-project.properties",
            ".github/scripts/sonar_resolve_target.py",
            ".github/scripts/tests/x.py",
        ):
            with self.subTest(path):
                self.check([path], ca.ALL_AREAS)

    def test_unrelated_paths_select_nothing(self):
        for path in (
            "docs/a.md", "README.md", "deploy/docker/Dockerfile",
            ".github/workflows/client.yml", "translations/x.json",
        ):
            with self.subTest(path):
                self.check([path], ())

    def test_mixed_areas_keep_canonical_order(self):
        self.check(["server/node-service/a.ts", "client/b.ts"], (C, N))
        self.check(["client/b.ts", "server/api-service/A.java", "server/node-service/a.ts"], ca.ALL_AREAS)

    def test_prefix_confusion_matches_nothing(self):
        for path in ("server/api-service-evil/x", "clientx/a", "server/node-service2/a", "client", "server/api-service"):
            with self.subTest(path):
                self.check([path], ())

    def test_count_limit(self):
        self.check([f"docs/{i}.md" for i in range(ca.MAX_CHANGED_PATHS)], ())
        self.check([f"docs/{i}.md" for i in range(ca.MAX_CHANGED_PATHS + 1)], ca.ALL_AREAS)

    def test_empty_list(self):
        self.check([], ())

    def test_gitattributes_at_any_depth_selects_every_area(self):
        for path in (".gitattributes", "client/.gitattributes", "docs/x/.gitattributes"):
            with self.subTest(path):
                self.check([path], ca.ALL_AREAS)

    def test_gitattributes_name_confusion_is_mapped_normally(self):
        self.check(["client/gitattributes"], (C,))
        self.check(["client/.gitattributes.bak"], (C,))
        self.check(["docs/x.gitattributes", "docs/.gitattributesx"], ())

    def test_parent_configuration_edges(self):
        cases = {
            "root lombok.config": ("lombok.config", (J,)),
            "server lombok.config": ("server/lombok.config", (J,)),
            "api-service lombok.config": ("server/api-service/lombok.config", (J,)),
            "root .mvn maven.config": (".mvn/maven.config", (J,)),
            "server .mvn jvm.config": ("server/.mvn/jvm.config", (J,)),
            "root .yarnrc.yml": (".yarnrc.yml", (C, N)),
            "server .yarnrc.yml": ("server/.yarnrc.yml", (N,)),
            "client .yarnrc.yml": ("client/.yarnrc.yml", (C,)),
        }
        for name, (path, expected) in cases.items():
            with self.subTest(name):
                self.check([path], expected)

    def test_parent_configuration_name_confusion_matches_nothing(self):
        self.check(["docs/lombok.config", "xlombok.config", ".mvnx/a", "docs/.mvn/a", "server/.yarnrc.yml.bak"], ())

    def test_root_node_files_select_both_node_areas(self):
        for path in ("package.json", "yarn.lock", "package-lock.json", "node_modules/axios/index.js"):
            with self.subTest(path):
                self.check([path], (C, N))

    def test_nested_package_json_stays_in_its_own_area(self):
        self.check(["client/package.json"], (C,))
        self.check(["server/node-service/package.json"], (N,))

    def test_root_node_file_plus_pom_is_every_area_in_order(self):
        self.check(["package.json", "server/api-service/pom.xml"], ca.ALL_AREAS)

    def test_root_node_name_confusion_matches_nothing(self):
        self.check(["xnode_modules/a", "node_modules", "xpackage.json", "docs/yarn.lock"], ())


class DeriveTest(unittest.TestCase):
    DIFF_ARGV = ["git", "-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", "-z", MERGE_BASE, HEAD]

    def derive(self, popen, base=BASE_SHA, head=HEAD):
        return ca.derive_areas(ca.MODE_PR, base, head, popen=popen)

    def test_push_is_every_area_and_never_runs_git(self):
        popen = make_popen()
        areas, reason = ca.derive_areas(ca.MODE_PUSH, popen=popen)
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertEqual(popen.calls, [], "push mode must not call git")
        self.assertEqual(reason, "push: every area")

    def test_pr_runs_bounded_merge_base_all_then_bounded_diff_with_exact_argv(self):
        popen = stubs(["client/a.ts", "docs/b.md"])
        areas, reason = self.derive(popen)
        self.assertEqual(areas, (C,))
        self.assertEqual(reason, "2 changed paths")
        self.assertEqual(len(popen.calls), 2)
        for argv, kwargs in popen.calls:
            self.assertIs(kwargs["stdout"], subprocess.PIPE)
            self.assertIs(kwargs["stderr"], subprocess.DEVNULL, "no diagnostics are kept")
        self.assertEqual(popen.calls[0][0], ["git", "merge-base", "--all", BASE_SHA, HEAD])
        self.assertEqual(popen.calls[1][0], self.DIFF_ARGV)

    def test_empty_base_widens_without_running_git(self):
        popen = make_popen()
        areas, reason = ca.derive_areas(ca.MODE_PR, "", HEAD, popen=popen)
        self.assertEqual((areas, reason), (ca.ALL_AREAS, "no trusted base, every area"))
        self.assertEqual(popen.calls, [])
        areas, reason = ca.derive_areas(ca.MODE_PR, head=HEAD, popen=popen)
        self.assertEqual(reason, "no trusted base, every area", "an omitted base is an empty base")

    def test_branch_names_are_no_longer_accepted_as_base(self):
        for base in ("origin/dev", "origin/main", "dev"):
            with self.subTest(base=base):
                popen = make_popen()
                with self.assertRaises(ca.InvalidValueError):
                    ca.derive_areas(ca.MODE_PR, base, HEAD, popen=popen)
                self.assertEqual(popen.calls, [])

    def test_names_with_space_and_newline_are_kept_verbatim(self):
        paths = ["client/with space.ts", "server/node-service/new\nline.ts"]
        self.assertEqual(ca.changed_paths(BASE_SHA, HEAD, popen=stubs(paths)), paths)
        self.assertEqual(self.derive(stubs(paths))[0], (C, N))

    def test_names_split_across_chunks_are_joined(self):
        proc = FakeProc(ChunkStream([b"client/a", b".ts\0docs/b", b".md\0", b"server/node-service/c.ts\0"]))
        paths = ca.changed_paths(BASE_SHA, HEAD, popen=make_popen(mb(), proc))
        self.assertEqual(paths, ["client/a.ts", "docs/b.md", "server/node-service/c.ts"])

    def test_non_utf8_names_never_raise(self):
        popen = make_popen(mb(), FakeProc(ChunkStream([b"client/\xff.ts\0docs/\xfe\0"])))
        paths = ca.changed_paths(BASE_SHA, HEAD, popen=popen)
        self.assertEqual([os.fsencode(p) for p in paths], [b"client/\xff.ts", b"docs/\xfe"])
        self.assertEqual(ca.areas_for_paths(paths), (C,))

    def test_cwd_is_passed_through(self):
        popen = stubs([])
        ca.derive_areas(ca.MODE_PR, BASE_SHA, HEAD, cwd="/some/dir", popen=popen)
        self.assertEqual([kw["cwd"] for _, kw in popen.calls], ["/some/dir", "/some/dir"])

    def test_git_failures_widen_to_every_area(self):
        cases = {
            "merge-base exit 128": make_popen(FakeProc(ChunkStream([]), 128)),
            "merge-base exit 1 with a sha": make_popen(mb(returncode=1)),
            "merge-base garbage": make_popen(FakeProc(ChunkStream([b"not-a-sha\n"]))),
            "merge-base mixed garbage": make_popen(FakeProc(ChunkStream([MERGE_BASE.encode() + b"\nnope\n"]))),
            "merge-base empty": make_popen(FakeProc(ChunkStream([b"\n"]))),
            "merge-base non-ascii": make_popen(FakeProc(ChunkStream([b"\xff" * 40 + b"\n"]))),
            "merge-base cannot start": make_popen(OSError("no git")),
            "diff exit 1": make_popen(mb(), names_proc(["client/a.ts"], 1)),
            "diff cannot start": make_popen(mb(), OSError("gone")),
        }
        for name, popen in cases.items():
            with self.subTest(name):
                areas, reason = self.derive(popen)
                self.assertEqual(areas, ca.ALL_AREAS)
                self.assertIn("diff failed", reason)

    def test_several_merge_bases_widen(self):
        other = "d" * 40
        popen = make_popen(FakeProc(ChunkStream([f"{MERGE_BASE}\n{other}\n".encode()])))
        areas, reason = self.derive(popen)
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertIn("merge bases, every area", reason)
        self.assertEqual(len(popen.calls), 1, "no diff is run against an ambiguous base")

    def test_merge_base_output_is_capped_and_the_child_killed(self):
        stream = ShaLinesStream()
        proc = FakeProc(stream)
        popen = make_popen(proc)
        areas, reason = self.derive(popen)
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertIn("merge bases, every area", reason)
        self.assertTrue(proc.killed.is_set() and proc.waited and stream.closed)
        self.assertLessEqual(stream.bytes_read, ca.MERGE_BASE_READ_BYTES + 1, "only the cap (plus one byte) is read")
        self.assertEqual(len(popen.calls), 1)

    def test_merge_base_output_exactly_at_the_cap_is_read_to_eof(self):
        line = (MERGE_BASE + "\n").encode()
        padded = line + b"\n" * (ca.MERGE_BASE_READ_BYTES - len(line))
        self.assertEqual(len(padded), ca.MERGE_BASE_READ_BYTES)
        proc = FakeProc(ChunkStream([padded]))
        self.assertEqual(ca.changed_paths(BASE_SHA, HEAD, popen=make_popen(proc, names_proc([]))), [])

    def test_children_are_always_killed_and_reaped(self):
        merge_proc, diff_proc = mb(), names_proc(["docs/a.md"])
        self.derive(make_popen(merge_proc, diff_proc))
        for proc in (merge_proc, diff_proc):
            self.assertTrue(proc.killed.is_set() and proc.waited and proc.stdout.closed)

    def test_endless_output_is_cut_off_and_bounded(self):
        stream = EndlessStream()
        proc = FakeProc(stream)
        areas, reason = self.derive(make_popen(mb(), proc))
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertIn("more than 3000 changed paths, every area", reason)
        self.assertTrue(proc.killed.is_set(), "the child must be killed")
        self.assertTrue(proc.waited, "the child must be reaped")
        self.assertLess(stream.bytes_read, 1024 * 1024, f"read {stream.bytes_read} bytes")

    def test_exactly_max_paths_is_not_too_many(self):
        paths = [f"docs/{i}.md" for i in range(ca.MAX_CHANGED_PATHS)]
        self.assertEqual(self.derive(stubs(paths)), ((), "3000 changed paths"))
        areas, reason = self.derive(stubs(paths + ["docs/one-more.md"]))
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertIn("more than 3000", reason)

    def test_stalled_git_is_killed_at_the_deadline(self):
        killed = threading.Event()
        proc = FakeProc(BlockingStream(killed), killed=killed)
        original = ca.GIT_TIMEOUT_SECONDS
        ca.GIT_TIMEOUT_SECONDS = 0.05
        self.addCleanup(setattr, ca, "GIT_TIMEOUT_SECONDS", original)
        areas, reason = self.derive(make_popen(mb(), proc))
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertIn("diff failed", reason)
        self.assertIn("exceeded", reason)
        self.assertTrue(killed.is_set() and proc.waited)

    def test_bad_head_is_refused_not_widened(self):
        for base in (BASE_SHA, ""):
            for head in ("", "A" * 40, "a" * 39, "a" * 40 + "\n"):
                with self.subTest(base=base, head=head):
                    popen = make_popen()
                    with self.assertRaises(ca.InvalidValueError):
                        ca.derive_areas(ca.MODE_PR, base, head, popen=popen)
                    self.assertEqual(popen.calls, [], "git must not run on an invalid head")

    def test_bad_base_is_refused(self):
        for base in ("HEAD", "--upload-pack=x", "origin/a b", "origin/", "main", "B" * 40, "b" * 39, "b" * 40 + "\n", " "):
            with self.subTest(base=base):
                popen = make_popen()
                with self.assertRaises(ca.InvalidValueError):
                    ca.derive_areas(ca.MODE_PR, base, HEAD, popen=popen)
                self.assertEqual(popen.calls, [])

    def test_unknown_mode(self):
        with self.assertRaises(ca.InvalidValueError):
            ca.derive_areas("merge_group", BASE_SHA, HEAD, popen=make_popen())


class DiffFramingTest(unittest.TestCase):
    """Under `git diff -z` every record is NUL-terminated; anything else is a framing error."""

    def read(self, *chunks):
        return ca.changed_paths(BASE_SHA, HEAD, popen=make_popen(mb(), FakeProc(ChunkStream(list(chunks)))))

    def test_empty_output_means_no_changes(self):
        self.assertEqual(self.read(b""), [])
        self.assertEqual(self.read(), [])

    def test_framing_errors_widen_to_every_area(self):
        cases = {
            "two consecutive NULs": [b"a\0\0b\0"],
            "output starting with NUL": [b"\0"],
            "empty record across chunks": [b"a\0", b"\0b\0"],
            "unterminated final name": [b"client/a.ts"],
            "unterminated after complete names": [b"client/a.ts\0docs/b"],
            "unterminated tail in a later chunk": [b"client/a.ts\0", b"docs/b"],
        }
        for name, chunks in cases.items():
            with self.subTest(name):
                with self.assertRaises(ca.GitDiffError):
                    self.read(*chunks)
                popen = make_popen(mb(), FakeProc(ChunkStream(list(chunks))))
                areas, reason = ca.derive_areas(ca.MODE_PR, BASE_SHA, HEAD, popen=popen)
                self.assertEqual(areas, ca.ALL_AREAS)
                self.assertIn("diff failed", reason)

    def test_well_framed_output_is_accepted(self):
        self.assertEqual(self.read(b"a\0b\0"), ["a", "b"])
        self.assertEqual(self.read(b"a\0", b"b\0"), ["a", "b"])

    def test_over_long_unterminated_record_widens_with_bounded_reads(self):
        class NoNulStream(EndlessStream):
            def read(self, size=-1):
                self.bytes_read += size
                return b"x" * size

        stream = NoNulStream()
        proc = FakeProc(stream)
        areas, reason = ca.derive_areas(ca.MODE_PR, BASE_SHA, HEAD, popen=make_popen(mb(), proc))
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertIn("diff failed, every area: a changed path longer than 4096 bytes", reason)
        self.assertTrue(proc.killed.is_set() and proc.waited and stream.closed)
        self.assertLessEqual(stream.bytes_read, ca.DIFF_CHUNK_BYTES, "only the first chunk may be read")

    def test_record_length_limit_is_exact(self):
        ok = b"docs/" + b"a" * (ca.MAX_PATH_BYTES - 5)
        self.assertEqual(len(ok), ca.MAX_PATH_BYTES)
        self.assertEqual(len(self.read(ok + b"\0")), 1)
        cases = {
            "terminated, one read": [ok + b"a\0"],
            "terminated, split over two reads": [ok[:2000], ok[2000:] + b"a", b"\0"],
            "unterminated at EOF": [ok + b"a"],
        }
        for name, chunks in cases.items():
            with self.subTest(name):
                with self.assertRaises(ca.GitDiffError):
                    self.read(*chunks)

    def test_counting_stops_at_the_first_name_over_the_limit(self):
        too_long = b"x" * (ca.MAX_PATH_BYTES + 1) + b"\0"
        chunk = b"docs/a\0" * (ca.MAX_CHANGED_PATHS + 1) + too_long
        proc = FakeProc(ChunkStream([chunk]))
        with self.assertRaises(ca.TooManyPathsError, msg="the over-long record after name 3001 must never be parsed"):
            ca.changed_paths(BASE_SHA, HEAD, popen=make_popen(mb(), proc))
        self.assertTrue(proc.killed.is_set() and proc.waited)


@unittest.skipUnless(shutil.which("git"), "git is not on PATH")
class RealGitTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.repo = self._tmp.name
        self.git("init", "-q")
        self.write("README.md", "base\n")
        self.write("server/api-service/x.java", "class X {}\n")
        self.commit("base")
        self.base = self.rev("HEAD")

    def git(self, *args):
        proc = subprocess.run(
            ["git", "-c", "user.email=t@example.invalid", "-c", "user.name=t",
             "-c", "commit.gpgsign=false", *args],
            cwd=self.repo, capture_output=True, text=True, check=False,
        )
        self.assertEqual(proc.returncode, 0, f"git {args} failed: {proc.stderr}")
        return proc.stdout

    def rev(self, name):
        return self.git("rev-parse", name).strip()

    def write(self, rel, text):
        self.write_bytes(os.fsencode(rel), text.encode())

    def write_bytes(self, rel, data):
        path = os.path.join(os.fsencode(self.repo), rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as handle:
            handle.write(data)

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def derive(self, head, base=None, **kwargs):
        return ca.derive_areas(ca.MODE_PR, base=base or self.base, head=head, cwd=self.repo, **kwargs)

    def test_client_and_docs_change_maps_to_client(self):
        self.git("checkout", "-q", "-b", "feature")
        self.write("client/a.ts", "export {}\n")
        self.write("docs/b.md", "doc\n")
        self.commit("feature")
        areas, reason = self.derive(self.rev("HEAD"))
        self.assertEqual(areas, (C,), reason)

    def test_rename_out_of_java_still_selects_java(self):
        self.git("checkout", "-q", "-b", "rename")
        self.write("docs/x.java", "class X {}\n")
        os.remove(os.path.join(self.repo, "server/api-service/x.java"))
        self.commit("rename")
        areas, reason = self.derive(self.rev("HEAD"))
        self.assertIn(J, areas, f"--no-renames must list the deleted old path; reason={reason}")

    def test_unknown_head_widens(self):
        areas, reason = ca.derive_areas(ca.MODE_PR, base=self.base, head="d" * 40, cwd=self.repo)
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertIn("diff failed", reason)

    def test_criss_cross_history_has_several_merge_bases(self):
        self.git("checkout", "-q", "-b", "x")
        self.write("x.txt", "x\n")
        self.commit("x1")
        x1 = self.rev("HEAD")
        self.git("checkout", "-q", "-b", "y", self.base)
        self.write("y.txt", "y\n")
        self.commit("y1")
        self.git("checkout", "-q", "x")
        self.git("merge", "-q", "--no-ff", "-m", "mx", "y")
        mx = self.rev("HEAD")
        self.git("checkout", "-q", "y")
        self.git("merge", "-q", "--no-ff", "-m", "my", x1)
        my = self.rev("HEAD")
        printed = self.git("merge-base", "--all", mx, my).split()
        self.assertEqual(len(printed), 2, f"git itself must print two merge bases: {printed}")
        areas, reason = self.derive(my, base=mx)
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertIn("merge bases", reason)

    def test_non_utf8_names(self):
        self.git("checkout", "-q", "-b", "bytes")
        self.write_bytes(b"client/\xff.ts", b"export {}\n")
        self.commit("client")
        areas, reason = self.derive(self.rev("HEAD"))
        self.assertEqual(areas, (C,), reason)
        self.git("checkout", "-q", "-b", "docs-bytes", self.base)
        self.write_bytes(b"docs/\xff.md", b"doc\n")
        self.commit("docs")
        areas, reason = self.derive(self.rev("HEAD"))
        self.assertEqual(areas, (), reason)

    def test_path_count_limit_with_real_git(self):
        self.git("checkout", "-q", "-b", "many")
        for i in range(ca.MAX_CHANGED_PATHS):
            self.write(f"docs/{i}.md", "d\n")
        self.commit("3000")
        areas, reason = self.derive(self.rev("HEAD"))
        self.assertEqual((areas, reason), ((), "3000 changed paths"))
        self.write("docs/extra.md", "d\n")
        self.commit("3001")
        areas, reason = self.derive(self.rev("HEAD"))
        self.assertEqual(areas, ca.ALL_AREAS)
        self.assertIn("more than 3000", reason)


class InputsTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = self._tmp.name

    def touch(self, rel):
        path = Path(self.root, rel)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x")
        return str(path)

    def populate(self, *areas):
        return [self.touch(rel) for area in areas for rel in ca.REQUIRED_INPUTS[area]]

    def test_all_present_returns_paths_in_order(self):
        expected = self.populate(J, C)
        self.assertEqual(len(expected), 5)
        self.assertEqual(ca.required_inputs((J, C), self.root), expected)

    def test_missing_input_names_area_and_file(self):
        self.touch("sonar-artifact/sonar-binaries.tar")
        with self.assertRaises(ca.MissingInputError) as ctx:
            ca.required_inputs((J,), self.root)
        self.assertIn("java", str(ctx.exception))
        self.assertIn("sonar-artifact/jacoco.xml", str(ctx.exception))

    def test_symlink_input_is_refused(self):
        self.populate(J)
        jacoco = Path(self.root, "sonar-artifact/jacoco.xml")
        real = Path(self.root, "real.xml")
        real.write_text("x")
        jacoco.unlink()
        jacoco.symlink_to(real)
        with self.assertRaises(ca.MissingInputError):
            ca.required_inputs((J,), self.root)

    def test_symlinked_artifact_directory_is_refused(self):
        self.populate(C)
        directory = Path(self.root, "sonar-client-artifact")
        elsewhere = Path(self.root, "elsewhere")
        directory.rename(elsewhere)
        directory.symlink_to(elsewhere)
        with self.assertRaises(ca.MissingInputError) as ctx:
            ca.required_inputs((C,), self.root)
        self.assertIn("not a real directory", str(ctx.exception))

    def test_directory_input_is_refused(self):
        self.populate(N)
        target = Path(self.root, "sonar-node-service-artifact/lcov.info")
        target.unlink()
        target.mkdir()
        with self.assertRaises(ca.MissingInputError):
            ca.required_inputs((N,), self.root)

    def test_extra_artifacts_of_unchanged_areas_are_ignored(self):
        expected = self.populate(C)
        self.touch("sonar-artifact/sonar-binaries.tar")
        self.touch("sonar-node-service-artifact/lcov.info")
        self.assertEqual(ca.required_inputs((C,), self.root), expected)
        args = ca.extract_args((C,), self.root)
        self.assertNotIn("--archive", args)
        self.assertFalse(any("node-service" in a for a in args), args)

    def test_forged_metadata_is_not_consulted(self):
        meta = Path(self.root, "sonar-artifact/metadata.json")
        meta.parent.mkdir(parents=True)
        meta.write_text(json.dumps({"areas": [], "java": False, "changed": []}))
        with self.assertRaises(ca.MissingInputError):
            ca.required_inputs((J,), self.root)

    def test_temp_root_must_be_non_empty_without_whitespace(self):
        for root in ("", "/tmp/with space", "/tmp/tab\t", "/tmp/nl\n"):
            with self.subTest(root=root):
                with self.assertRaises(ca.InvalidValueError):
                    ca.required_inputs((), root)

    def test_parse_areas(self):
        self.assertEqual(ca.parse_areas(""), ())
        self.assertEqual(ca.parse_areas("client,java"), (J, C))
        self.assertEqual(ca.parse_areas("node-service,client,java"), ca.ALL_AREAS)
        for bad in ("java,evil", "JAVA", "java,java", " java", "java,", ",java"):
            with self.subTest(bad=bad):
                with self.assertRaises(ca.InvalidValueError):
                    ca.parse_areas(bad)


class ArgsTest(unittest.TestCase):
    JAVA_FILES = ["sonar-artifact/sonar-binaries.tar", "sonar-artifact/jacoco.xml"]
    CLIENT_FILES = [
        "sonar-client-artifact/lcov.info",
        "sonar-client-artifact/comps-lcov.info",
        "sonar-client-artifact/sdk-lcov.info",
    ]
    NODE_FILES = ["sonar-node-service-artifact/lcov.info"]
    JAVA_EXTRACT = [
        "--archive", "/t/sonar-artifact/sonar-binaries.tar",
        "--jacoco", "/t/sonar-artifact/jacoco.xml",
        "--jacoco-out", "/t/sonar-jacoco.xml",
    ]
    CLIENT_LCOV = [
        "--lcov", "/t/sonar-client-artifact/lcov.info",
        "--lcov", "/t/sonar-client-artifact/comps-lcov.info",
        "--lcov", "/t/sonar-client-artifact/sdk-lcov.info",
    ]
    NODE_LCOV = ["--node-service-lcov", "/t/sonar-node-service-artifact/lcov.info"]
    LCOV_OUT = ["--lcov-out", "/t/sonar-coverage-lcov.info"]
    JACOCO_ARG = "-Dsonar.coverage.jacoco.xmlReportPaths=/t/sonar-jacoco.xml"
    NO_BIN_ARG = "-Dsonar.java.binaries=/t/sonar-no-java-binaries"
    NO_JAVA_JACOCO_ARG = "-Dsonar.coverage.jacoco.xmlReportPaths=/t/sonar-no-java-area-jacoco.xml"
    LCOV_ARG = "-Dsonar.javascript.lcov.reportPaths=/t/sonar-coverage-lcov.info"
    NO_JAVA = f"{NO_BIN_ARG} {NO_JAVA_JACOCO_ARG}"

    def test_all_eight_subsets(self):
        table = [
            ("none", (), [], [], self.NO_JAVA),
            ("java", (J,), self.JAVA_EXTRACT, self.JAVA_FILES, self.JACOCO_ARG),
            ("client", (C,), self.CLIENT_LCOV + self.LCOV_OUT, self.CLIENT_FILES, f"{self.NO_JAVA} {self.LCOV_ARG}"),
            ("node-service", (N,), self.NODE_LCOV + self.LCOV_OUT, self.NODE_FILES, f"{self.NO_JAVA} {self.LCOV_ARG}"),
            ("java+client", (J, C), self.JAVA_EXTRACT + self.CLIENT_LCOV + self.LCOV_OUT,
             self.JAVA_FILES + self.CLIENT_FILES, f"{self.JACOCO_ARG} {self.LCOV_ARG}"),
            ("java+node-service", (J, N), self.JAVA_EXTRACT + self.NODE_LCOV + self.LCOV_OUT,
             self.JAVA_FILES + self.NODE_FILES, f"{self.JACOCO_ARG} {self.LCOV_ARG}"),
            ("client+node-service", (C, N), self.CLIENT_LCOV + self.NODE_LCOV + self.LCOV_OUT,
             self.CLIENT_FILES + self.NODE_FILES, f"{self.NO_JAVA} {self.LCOV_ARG}"),
            ("all", ca.ALL_AREAS, self.JAVA_EXTRACT + self.CLIENT_LCOV + self.NODE_LCOV + self.LCOV_OUT,
             self.JAVA_FILES + self.CLIENT_FILES + self.NODE_FILES, f"{self.JACOCO_ARG} {self.LCOV_ARG}"),
        ]
        self.assertEqual(len(table), 8)
        for name, areas, extract, files, scanner in table:
            with self.subTest(name):
                self.assertEqual(ca.extract_args(areas, "/t"), extract)
                self.assertEqual(ca.scanner_args(areas, "/t"), scanner)
                with tempfile.TemporaryDirectory() as root:
                    for area in ca.ALL_AREAS:  # every artifact exists; only the covered ones are required
                        for rel in ca.REQUIRED_INPUTS[area]:
                            path = Path(root, rel)
                            path.parent.mkdir(parents=True, exist_ok=True)
                            path.write_text("x")
                    self.assertEqual(
                        ca.required_inputs(areas, root),
                        [os.path.join(root, rel) for rel in files],
                        f"required inputs for {name}",
                    )


class MainTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = self._tmp.name

    def run_main(self, argv, env):
        stdout, stderr = io.StringIO(), io.StringIO()
        old_out, old_err = sys.stdout, sys.stderr
        sys.stdout, sys.stderr = stdout, stderr
        try:
            code = ca.main(argv, env)
        finally:
            sys.stdout, sys.stderr = old_out, old_err
        return code, stdout.getvalue(), stderr.getvalue()

    def touch_all(self, *areas):
        for area in areas:
            for rel in ca.REQUIRED_INPUTS[area]:
                path = Path(self.root, rel)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("x")

    def test_areas_push(self):
        code, out, err = self.run_main(["areas", "--mode", "push"], {})
        self.assertEqual(code, ca.EXIT_OK)
        self.assertEqual(out, "areas=java,client,node-service\njava=true\nclient=true\nnode_service=true\n")
        self.assertIn("sonar_changed_areas: push: every area", err)

    def test_node_service_report_is_passed_as_node_service_lcov_never_as_lcov(self):
        node_report = os.path.join(self.root, "sonar-node-service-artifact/lcov.info")
        for areas in ((N,), (C, N), ca.ALL_AREAS):
            with self.subTest(areas=areas):
                args = ca.extract_args(areas, self.root)
                self.assertIn(["--node-service-lcov", node_report], [args[i:i + 2] for i in range(len(args) - 1)])
                self.assertNotIn(["--lcov", node_report], [args[i:i + 2] for i in range(len(args) - 1)])
                self.assertEqual(args.count("--node-service-lcov"), 1)
                self.assertEqual(args.count("--lcov-out"), 1)
        self.touch_all(N)
        code, out, err = self.run_main(["inputs", "--areas", "node-service"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_OK, err)
        self.assertTrue(out.splitlines()[0].startswith("extract_args=--node-service-lcov "), out)
        self.assertNotIn(" --lcov ", out.splitlines()[0].replace("extract_args=", " ") + " ")

    def test_inputs_without_java_creates_empty_dir(self):
        self.touch_all(C)
        code, out, err = self.run_main(["inputs", "--areas", "client"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_OK, err)
        self.assertTrue(os.path.isdir(os.path.join(self.root, ca.NO_BINARIES_DIR)))
        self.assertEqual(os.listdir(os.path.join(self.root, ca.NO_BINARIES_DIR)), [])
        lines = out.splitlines()
        self.assertTrue(lines[0].startswith("extract_args=--lcov "), out)
        self.assertEqual(
            lines[1],
            f"scanner_args=-Dsonar.java.binaries={self.root}/sonar-no-java-binaries "
            f"-Dsonar.coverage.jacoco.xmlReportPaths={self.root}/sonar-no-java-area-jacoco.xml "
            f"-Dsonar.javascript.lcov.reportPaths={self.root}/sonar-coverage-lcov.info",
        )

    def test_inputs_with_java_creates_no_dir(self):
        self.touch_all(J)
        code, out, err = self.run_main(["inputs", "--areas", "java"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_OK, err)
        self.assertFalse(os.path.exists(os.path.join(self.root, ca.NO_BINARIES_DIR)))
        self.assertIn(f"scanner_args=-Dsonar.coverage.jacoco.xmlReportPaths={self.root}/sonar-jacoco.xml", out)

    def test_inputs_with_no_areas(self):
        code, out, err = self.run_main(["inputs", "--areas", ""], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_OK, err)
        self.assertEqual(
            out,
            f"extract_args=\nscanner_args=-Dsonar.java.binaries={self.root}/sonar-no-java-binaries "
            f"-Dsonar.coverage.jacoco.xmlReportPaths={self.root}/sonar-no-java-area-jacoco.xml\n",
        )

    def test_inputs_missing_file_fails(self):
        code, out, err = self.run_main(["inputs", "--areas", "node-service"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_FAILURE)
        self.assertEqual(out, "")
        self.assertIn("MissingInputError", err)

    def test_missing_runner_temp_fails(self):
        for env in ({}, {ca.ENV_TEMP_ROOT: ""}):
            with self.subTest(env=env):
                code, _, err = self.run_main(["inputs", "--areas", ""], env)
                self.assertEqual(code, ca.EXIT_FAILURE)
                self.assertIn("InvalidValueError", err)

    def test_existing_nonempty_no_binaries_dir_fails(self):
        self.touch_all(C)
        stale = Path(self.root, ca.NO_BINARIES_DIR, "Evil.class")
        stale.parent.mkdir()
        stale.write_text("x")
        code, _, err = self.run_main(["inputs", "--areas", "client"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_FAILURE)
        self.assertIn("InvalidValueError", err)

    def test_existing_empty_no_binaries_dir_is_accepted_but_symlink_is_not(self):
        self.touch_all(C)
        target = Path(self.root, ca.NO_BINARIES_DIR)
        target.mkdir()
        code, _, err = self.run_main(["inputs", "--areas", "client"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_OK, err)
        target.rmdir()
        elsewhere = Path(self.root, "elsewhere")
        elsewhere.mkdir()
        target.symlink_to(elsewhere)
        code, _, err = self.run_main(["inputs", "--areas", "client"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_FAILURE)
        self.assertIn("InvalidValueError", err)

    def test_inputs_without_java_writes_the_trusted_empty_jacoco_report(self):
        self.touch_all(N)
        code, _, err = self.run_main(["inputs", "--areas", "node-service"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_OK, err)
        written = Path(self.root, ca.NO_JAVA_JACOCO).read_bytes()
        self.assertEqual(written, ca.NO_JAVA_JACOCO_CONTENT.encode())
        self.assertEqual(
            ca.NO_JAVA_JACOCO_CONTENT,
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><!DOCTYPE report PUBLIC '
            '"-//JACOCO//DTD Report 1.1//EN" "report.dtd"><report name="no-java-area"></report>',
        )

    def test_inputs_with_java_writes_no_jacoco_report(self):
        self.touch_all(J)
        code, _, err = self.run_main(["inputs", "--areas", "java"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_OK, err)
        self.assertFalse(os.path.lexists(os.path.join(self.root, ca.NO_JAVA_JACOCO)))

    def test_identical_existing_jacoco_report_is_accepted(self):
        self.touch_all(C)
        Path(self.root, ca.NO_JAVA_JACOCO).write_text(ca.NO_JAVA_JACOCO_CONTENT)
        code, _, err = self.run_main(["inputs", "--areas", "client"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_OK, err)

    def test_existing_jacoco_report_with_other_content_fails(self):
        self.touch_all(C)
        Path(self.root, ca.NO_JAVA_JACOCO).write_text("<report><sessioninfo/></report>")
        code, _, err = self.run_main(["inputs", "--areas", "client"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_FAILURE)
        self.assertIn("InvalidValueError", err)

    def test_existing_jacoco_report_that_is_a_symlink_or_directory_fails(self):
        self.touch_all(C)
        real = Path(self.root, "real.xml")
        real.write_text(ca.NO_JAVA_JACOCO_CONTENT)
        link = Path(self.root, ca.NO_JAVA_JACOCO)
        link.symlink_to(real)
        code, _, err = self.run_main(["inputs", "--areas", "client"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_FAILURE, "a symlink with the right content is still refused")
        self.assertIn("InvalidValueError", err)
        link.unlink()
        link.mkdir()
        code, _, err = self.run_main(["inputs", "--areas", "client"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_FAILURE)
        self.assertIn("InvalidValueError", err)

    def test_areas_pr_with_malformed_base_fails(self):
        code, out, err = self.run_main(["areas", "--mode", "pr", "--base", "main", "--head", HEAD], {})
        self.assertEqual(code, ca.EXIT_FAILURE)
        self.assertEqual(out, "")
        self.assertIn("InvalidValueError", err)

    def test_areas_pr_with_empty_or_omitted_base_widens(self):
        for argv in (["areas", "--mode", "pr", "--base", "", "--head", HEAD], ["areas", "--mode", "pr", "--head", HEAD]):
            with self.subTest(argv=argv):
                code, out, err = self.run_main(argv, {})
                self.assertEqual(code, ca.EXIT_OK, err)
                self.assertTrue(out.startswith("areas=java,client,node-service\n"), out)
                self.assertIn("sonar_changed_areas: no trusted base, every area", err)

    def test_bad_areas_argument_fails(self):
        code, _, err = self.run_main(["inputs", "--areas", "java,evil"], {ca.ENV_TEMP_ROOT: self.root})
        self.assertEqual(code, ca.EXIT_FAILURE)
        self.assertIn("InvalidValueError", err)

    def test_format_outputs_refuses_newlines(self):
        for value in ("a\nb", "a\rb"):
            with self.subTest(value=value):
                with self.assertRaises(ca.InvalidValueError):
                    ca.format_outputs({"k": value})


if __name__ == "__main__":
    unittest.main()
