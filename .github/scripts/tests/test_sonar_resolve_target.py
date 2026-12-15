import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import sonar_resolve_target as rt  # noqa: E402

REPO = "lowcoder-org/lowcoder"
SHA = "a" * 40
OTHER_SHA = "b" * 40
PR = "2201"
FORK = "someone/lowcoder"


def base_env(**overrides):
    env = {
        "REPO": REPO,
        "DEFAULT_BRANCH": "main",
        "RUN_EVENT": "pull_request",
        "RUN_HEAD_SHA": SHA,
        "RUN_HEAD_BRANCH": "feature",
        "RUN_HEAD_REPO": FORK,
    }
    env.update(overrides)
    return env


def pr_meta(**overrides):
    meta = {"event": "pull_request", "pr_number": PR, "head_sha": SHA}
    meta.update(overrides)
    return meta


def api_pr(**overrides):
    payload = {
        "state": "open",
        "head": {"sha": SHA, "ref": "feature/x", "repo": {"full_name": FORK}},
        "base": {"ref": "dev", "repo": {"full_name": REPO}},
    }
    payload.update(overrides)
    return payload


def stub(payload):
    calls = []

    def fetch(repo, number):
        calls.append((repo, number))
        return payload

    fetch.calls = calls
    return fetch


class ResolvePullRequestTest(unittest.TestCase):
    def test_happy_path_builds_scanner_args_from_api_values(self):
        fetch = stub(api_pr())
        out = rt.resolve(base_env(), pr_meta(), fetch)
        self.assertEqual(out["mode"], rt.MODE_PR)
        self.assertEqual(out["pr_number"], PR)
        self.assertEqual(fetch.calls, [(REPO, PR)])
        self.assertEqual(out["base_sha"], "", "no RUN_PULL_REQUESTS: no base sha")
        self.assertEqual(
            out["scanner_args"],
            f"-Dsonar.scm.revision={SHA} -Dsonar.pullrequest.key={PR} "
            "-Dsonar.pullrequest.branch=feature/x -Dsonar.pullrequest.base=dev",
        )

    def test_metadata_branch_names_are_ignored(self):
        meta = pr_meta(head_ref="evil -Dsonar.host.url=https://x", base_ref="$(id)")
        out = rt.resolve(base_env(), meta, stub(api_pr()))
        self.assertNotIn("evil", out["scanner_args"])
        self.assertNotIn("$(id)", out["scanner_args"])

    def test_metadata_sha_mismatch(self):
        with self.assertRaises(rt.MetadataError):
            rt.resolve(base_env(), pr_meta(head_sha=OTHER_SHA), stub(api_pr()))

    def test_metadata_event_mismatch(self):
        with self.assertRaises(rt.MetadataError):
            rt.resolve(base_env(), pr_meta(event="push"), stub(api_pr()))

    def test_api_head_sha_mismatch(self):
        payload = api_pr(head={"sha": OTHER_SHA, "ref": "f", "repo": {"full_name": FORK}})
        with self.assertRaises(rt.PullRequestMismatchError):
            rt.resolve(base_env(), pr_meta(), stub(payload))

    def test_head_repo_mismatch(self):
        payload = api_pr(head={"sha": SHA, "ref": "f", "repo": {"full_name": "other/repo"}})
        with self.assertRaises(rt.PullRequestMismatchError):
            rt.resolve(base_env(), pr_meta(), stub(payload))

    def test_null_head_repo_fails(self):
        payload = api_pr(head={"sha": SHA, "ref": "f", "repo": None})
        with self.assertRaises(rt.PullRequestMismatchError):
            rt.resolve(base_env(), pr_meta(), stub(payload))

    def test_base_repo_mismatch(self):
        payload = api_pr(base={"ref": "dev", "repo": {"full_name": "other/repo"}})
        with self.assertRaises(rt.PullRequestMismatchError):
            rt.resolve(base_env(), pr_meta(), stub(payload))

    def test_closed_pr(self):
        with self.assertRaises(rt.PullRequestMismatchError):
            rt.resolve(base_env(), pr_meta(), stub(api_pr(state="closed")))

    def test_bad_pr_numbers(self):
        for bad in ["12a", "0", "-1", "1 2", "12345678901", "", None, 12, "12\n", "12\r\n"]:
            with self.subTest(pr_number=bad):
                with self.assertRaises(rt.InvalidValueError):
                    rt.resolve(base_env(), pr_meta(pr_number=bad), stub(api_pr()))

    def test_bad_refs_from_api(self):
        for bad in ["a b", "a$b", "a`b", "a\nb", "feature\n", "-leading", ""]:
            with self.subTest(ref=bad):
                payload = api_pr(head={"sha": SHA, "ref": bad, "repo": {"full_name": FORK}})
                with self.assertRaises(rt.InvalidValueError):
                    rt.resolve(base_env(), pr_meta(), stub(payload))

    def test_bad_run_sha(self):
        for bad in ["", "A" * 40, "a" * 39, "g" * 40, "a" * 40 + "\n"]:
            with self.subTest(sha=bad):
                with self.assertRaises(rt.InvalidValueError):
                    rt.resolve(base_env(RUN_HEAD_SHA=bad), pr_meta(), stub(api_pr()))


BASE_SHA = "c" * 40


def event_prs(*entries):
    return json.dumps(list(entries))


def event_pr(**overrides):
    entry = {
        "number": int(PR),
        "head": {"sha": SHA, "ref": "feature/x"},
        "base": {"sha": BASE_SHA, "ref": "dev"},
    }
    entry.update(overrides)
    return entry


class BaseShaTest(unittest.TestCase):
    def resolve(self, text, head_repo=REPO):
        env = base_env(RUN_HEAD_REPO=head_repo, **({} if text is None else {rt.ENV_PULL_REQUESTS: text}))
        payload = api_pr(head={"sha": SHA, "ref": "feature/x", "repo": {"full_name": head_repo}})
        return rt.resolve(env, pr_meta(), stub(payload))

    def test_fork_singleton_gives_no_base_sha(self):
        out = self.resolve(event_prs(event_pr()), head_repo=FORK)
        self.assertEqual(out["base_sha"], "")
        self.assertEqual(out["pr_number"], PR, "the fork PR itself still binds")

    def test_one_matching_entry_hands_on_its_base_sha(self):
        out = self.resolve(event_prs(event_pr()))
        self.assertEqual(out["base_sha"], BASE_SHA)
        self.assertEqual(out["pr_number"], PR)
        self.assertEqual(list(out), ["mode", "pr_number", "head_sha", "base_sha", "scanner_args"])

    def test_entry_number_differing_from_metadata_is_refused(self):
        with self.assertRaises(rt.PullRequestMismatchError) as ctx:
            self.resolve(event_prs(event_pr(number=9999)))
        self.assertIn("9999", str(ctx.exception))
        self.assertIn(PR, str(ctx.exception))

    def test_empty_list_or_missing_env_gives_no_base_sha(self):
        for name, text in {"fork (empty list)": "[]", "missing": None, "empty string": "", "blank": "  \n"}.items():
            with self.subTest(name):
                self.assertEqual(self.resolve(text)["base_sha"], "")

    def test_two_entries_give_no_base_sha(self):
        out = self.resolve(event_prs(event_pr(), event_pr(number=2202)))
        self.assertEqual(out["base_sha"], "")

    def test_entry_inconsistent_with_the_api_gives_no_base_sha(self):
        cases = {
            "head sha differs": event_pr(head={"sha": OTHER_SHA, "ref": "feature/x"}),
            "base ref differs": event_pr(base={"sha": BASE_SHA, "ref": "main"}),
            "malformed base sha": event_pr(base={"sha": "zz", "ref": "dev"}),
            "uppercase base sha": event_pr(base={"sha": "C" * 40, "ref": "dev"}),
            "base sha with newline": event_pr(base={"sha": BASE_SHA + "\n", "ref": "dev"}),
            "no base sha": event_pr(base={"ref": "dev"}),
            "base sha not a string": event_pr(base={"sha": 5, "ref": "dev"}),
        }
        for name, entry in cases.items():
            with self.subTest(name):
                self.assertEqual(self.resolve(event_prs(entry))["base_sha"], "")

    def test_run_pull_requests_must_be_a_json_list_of_objects(self):
        for bad in ("{nope", "null", '{"number": 1}', "[1, 2]", '"text"'):
            with self.subTest(text=bad):
                with self.assertRaises(rt.EventDataError):
                    self.resolve(bad)

    def test_entry_number_comparison_is_by_string(self):
        self.assertEqual(self.resolve(event_prs(event_pr(number=PR)))["base_sha"], BASE_SHA)

    def test_push_has_no_base_sha_and_ignores_the_list(self):
        env = base_env(RUN_EVENT="push", RUN_HEAD_BRANCH="main", RUN_HEAD_REPO=REPO, RUN_PULL_REQUESTS="{nope")
        meta = {"event": "push", "pr_number": "", "head_sha": SHA}
        self.assertEqual(rt.resolve(env, meta, stub({}))["base_sha"], "")


class ResolvePushTest(unittest.TestCase):
    def env(self, **overrides):
        values = {"RUN_EVENT": "push", "RUN_HEAD_BRANCH": "main", "RUN_HEAD_REPO": REPO}
        values.update(overrides)
        return base_env(**values)

    def meta(self):
        return {"event": "push", "pr_number": "", "head_sha": SHA}

    def test_push_on_default_branch(self):
        fetch = stub({})
        out = rt.resolve(self.env(), self.meta(), fetch)
        self.assertEqual(out["mode"], rt.MODE_PUSH)
        self.assertEqual(out["scanner_args"], f"-Dsonar.scm.revision={SHA} -Dsonar.branch.name=main")
        self.assertEqual(out["base_sha"], "")
        self.assertEqual(fetch.calls, [])

    def test_push_from_other_branch(self):
        with self.assertRaises(rt.UnsupportedEventError):
            rt.resolve(self.env(RUN_HEAD_BRANCH="feature"), self.meta(), stub({}))

    def test_push_from_other_repo(self):
        with self.assertRaises(rt.UnsupportedEventError):
            rt.resolve(self.env(RUN_HEAD_REPO=FORK), self.meta(), stub({}))

    def test_other_event(self):
        with self.assertRaises(rt.UnsupportedEventError):
            rt.resolve(base_env(RUN_EVENT="schedule"), {"event": "schedule", "head_sha": SHA}, stub({}))


class MetadataAndOutputTest(unittest.TestCase):
    def write(self, text):
        handle = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
        handle.write(text)
        handle.close()
        self.addCleanup(os.unlink, handle.name)
        return handle.name

    def test_valid(self):
        self.assertEqual(rt.load_metadata(self.write('{"a": 1}')), {"a": 1})

    def test_oversized(self):
        path = self.write(json.dumps({"x": "y" * (rt.MAX_METADATA_BYTES + 1)}))
        with self.assertRaises(rt.MetadataError):
            rt.load_metadata(path)

    def test_not_an_object(self):
        with self.assertRaises(rt.MetadataError):
            rt.load_metadata(self.write("[1, 2]"))

    def test_not_json(self):
        with self.assertRaises(rt.MetadataError):
            rt.load_metadata(self.write("{nope"))

    def test_missing_file(self):
        with self.assertRaises(rt.MetadataError):
            rt.load_metadata("/nonexistent/metadata.json")

    def test_format_outputs_rejects_newline_injection(self):
        with self.assertRaises(rt.InvalidValueError):
            rt.format_outputs({"scanner_args": "a\nmode=evil"})

    def test_format_outputs(self):
        self.assertEqual(rt.format_outputs({"mode": "pr", "pr_number": "5"}), "mode=pr\npr_number=5\n")

    def test_fetch_pr_validates_inputs_before_running_gh(self):
        with self.assertRaises(rt.InvalidValueError):
            rt.fetch_pr("bad repo", "5")
        with self.assertRaises(rt.InvalidValueError):
            rt.fetch_pr(REPO + "\n", "5")
        with self.assertRaises(rt.InvalidValueError):
            rt.fetch_pr(REPO, "5\n")
        with self.assertRaises(rt.InvalidValueError):
            rt.fetch_pr(REPO, "5; id")


class MainAndConfinementTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.tmp = Path(self._tmp.name)
        self.metadata = self.tmp / "metadata.json"
        self.metadata.write_text(json.dumps({"event": "push", "pr_number": "", "head_sha": SHA}))
        self.env = {
            rt.ENV_TEMP_ROOT: str(self.tmp),
            "REPO": REPO,
            "DEFAULT_BRANCH": "main",
            "RUN_EVENT": "push",
            "RUN_HEAD_SHA": SHA,
            "RUN_HEAD_BRANCH": "main",
            "RUN_HEAD_REPO": REPO,
        }

    def run_main(self, metadata_path, env):
        stdout, stderr = io.StringIO(), io.StringIO()
        old_out, old_err = sys.stdout, sys.stderr
        sys.stdout, sys.stderr = stdout, stderr
        try:
            code = rt.main(["--metadata", str(metadata_path)], env)
        finally:
            sys.stdout, sys.stderr = old_out, old_err
        return code, stdout.getvalue(), stderr.getvalue()

    def test_main_happy_path_inside_temp_root(self):
        code, out, _ = self.run_main(self.metadata, self.env)
        self.assertEqual(code, rt.EXIT_OK)
        self.assertIn("mode=push\n", out)

    def test_main_rejects_metadata_outside_temp_root(self):
        outside = tempfile.TemporaryDirectory()
        self.addCleanup(outside.cleanup)
        elsewhere = Path(outside.name) / "metadata.json"
        elsewhere.write_text(self.metadata.read_text())
        code, out, err = self.run_main(elsewhere, self.env)
        self.assertEqual(code, rt.EXIT_FAILURE)
        self.assertEqual(out, "")
        self.assertIn("PathConfinementError", err)

    def test_main_rejects_dotdot_escape(self):
        code, _, err = self.run_main(self.tmp / ".." / "metadata.json", self.env)
        self.assertEqual(code, rt.EXIT_FAILURE)
        self.assertIn("PathConfinementError", err)

    def test_main_requires_temp_root_in_env(self):
        env = dict(self.env)
        del env[rt.ENV_TEMP_ROOT]
        code, _, err = self.run_main(self.metadata, env)
        self.assertEqual(code, rt.EXIT_FAILURE)
        self.assertIn("PathConfinementError", err)

    def test_partial_prefix_sibling_is_rejected(self):
        with self.assertRaises(rt.PathConfinementError):
            rt.confine_path(str(self.tmp) + "-evil/f", str(self.tmp), "x")

    def test_symlink_escape_is_rejected(self):
        outside = tempfile.TemporaryDirectory()
        self.addCleanup(outside.cleanup)
        link = self.tmp / "link"
        os.symlink(outside.name, link)
        with self.assertRaises(rt.PathConfinementError):
            rt.confine_path(str(link / "f"), str(self.tmp), "x")


if __name__ == "__main__":
    unittest.main(verbosity=2)
