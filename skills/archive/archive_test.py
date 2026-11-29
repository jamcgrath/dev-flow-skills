"""Tests for archive.py. Run: python3 -m unittest skills/archive/archive_test.py

Each test builds throwaway git repos and runs the script with a PATH holding only git and,
when a test wants one, a stub gh, so nothing reaches GitHub or the user's git config.
"""

import importlib.util
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import textwrap
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "archive.py")
_spec = importlib.util.spec_from_file_location("archive", SCRIPT)
archive = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(archive)

STUB_GH = textwrap.dedent("""\
    #!/bin/sh
    case "$STUB_GH" in
      pr) exec {cat} "$STUB_PR";;
      fail) echo 'HTTP 502: Bad Gateway' >&2; exit 1;;
      nohost) echo 'none of the git remotes configured for this repository point to a known GitHub host' >&2; exit 1;;
      *) echo 'no pull requests found for branch "x"' >&2; exit 1;;
    esac
    """)


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp)
        self.bin = os.path.join(self.tmp, "bin")
        os.makedirs(self.bin)
        os.symlink(shutil.which("git"), os.path.join(self.bin, "git"))
        gitconfig = os.path.join(self.tmp, "gitconfig")
        open(gitconfig, "w").close()
        self.env = {**os.environ, "PATH": self.bin, "GIT_CONFIG_GLOBAL": gitconfig, "GIT_CONFIG_NOSYSTEM": "1",
                    "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t.invalid",
                    "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t.invalid", "STUB_GH": "none"}
        self.arch = os.path.join(self.tmp, "arch")

    # helpers

    def stub_gh(self, mode="none", pr=None):
        path = os.path.join(self.bin, "gh")
        if not os.path.exists(path):
            with open(path, "w") as f:
                f.write(STUB_GH.replace("{cat}", shutil.which("cat")))
            os.chmod(path, 0o755)
        self.env["STUB_GH"] = mode
        if pr:
            self.env["STUB_PR"] = os.path.join(self.tmp, "pr.json")
            with open(self.env["STUB_PR"], "w") as f:
                json.dump(pr, f)

    def git(self, cwd, *args):
        return subprocess.run(["git", *args], cwd=cwd, env=self.env, check=True,
                              capture_output=True, text=True).stdout

    def repo(self, name, remote=None, default="main", branch=None):
        path = os.path.join(self.tmp, name)
        os.makedirs(path)
        self.git(path, "init", "-q", "-b", default)
        self.git(path, "commit", "-q", "--allow-empty", "-m", "base")
        if remote:
            self.git(path, "remote", "add", "origin", remote)
        if branch:
            self.git(path, "switch", "-qc", branch)
            self.git(path, "commit", "-q", "--allow-empty", "-m", "run commit")
        return path

    def artifact(self, repo, task, rel, content):
        path = os.path.join(repo, ".dev-flow", task, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb" if isinstance(content, bytes) else "w") as f:
            f.write(content)

    def run_archive(self, cwd, *args, archive_dir=None):
        cmd = [sys.executable, SCRIPT, *args]
        if args and args[0] in ("add", "rebuild", "search") and "--archive" not in args:
            cmd += ["--archive", archive_dir or self.arch]
        return subprocess.run(cmd, cwd=cwd, env=self.env, capture_output=True, text=True)

    def ok(self, cwd, *args, **kw):
        p = self.run_archive(cwd, *args, **kw)
        self.assertEqual(p.returncode, 0, p.stderr)
        return p.stdout

    def query(self, sql, archive_dir=None):
        db = sqlite3.connect(os.path.join(archive_dir or self.arch, "archive.db"))
        try:
            return db.execute(sql).fetchall()
        finally:
            db.close()

    # search

    def test_search_matches_terms_spread_across_a_run(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-12-thing")
        self.stub_gh()
        self.artifact(r, "PROJ-12", "PLAN.md", "the zebra decision")
        self.ok(r, "add")
        self.assertIn("me/shop/PROJ-12/PLAN.md", self.ok(r, "search", "PROJ-12", "zebra"))
        self.assertIn("No matches.", self.ok(r, "search", "PROJ-12", "giraffe"))

    def test_any_text_file_and_file_names_are_searchable(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-1-x")
        self.stub_gh()
        self.artifact(r, "PROJ-1", "DEBRIEF.html", "<p>numbat</p>")
        self.artifact(r, "PROJ-1", "uniquefilename.txt", "text")
        self.ok(r, "add")
        self.assertIn("DEBRIEF.html", self.ok(r, "search", "numbat"))
        self.assertIn("uniquefilename.txt", self.ok(r, "search", "uniquefilename"))

    def test_repo_filter_is_literal(self):
        self.stub_gh()
        for name in ("foo_bar", "fooXbar"):
            r = self.repo(name, f"git@github.com:me/{name}.git", branch="feature/T-1")
            self.artifact(r, "T-1", "PLAN.md", "shared word")
            self.ok(r, "add")
        found = self.ok(self.tmp, "search", "shared", "--repo", "foo_bar")
        self.assertIn("me/foo_bar/", found)
        self.assertNotIn("me/fooXbar/", found)

    # non-text files

    def test_non_text_files_go_to_files_dir_and_urls_follow_a_move(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-1-x")
        self.stub_gh()
        self.artifact(r, "PROJ-1", "PLAN.md", "plan")
        self.artifact(r, "PROJ-1", "shots/s.png", b"\x89PNG\r\n\x1a\n\0\0bin")
        self.ok(r, "add", "--archive", "../arch")  # relative, with a binary in the run
        self.assertTrue(os.path.isfile(os.path.join(self.arch, "_files/me/shop/PROJ-1/shots/s.png")))
        self.assertFalse(os.path.exists(os.path.join(self.arch, "me/shop/PROJ-1/shots/s.png")))
        meta = json.load(open(os.path.join(self.arch, "me/shop/PROJ-1/RUN.json")))
        self.assertEqual(meta["files"][0]["stored"], "_files/me/shop/PROJ-1/shots/s.png")
        moved = os.path.join(self.tmp, "moved")
        os.rename(self.arch, moved)
        self.ok(r, "rebuild", archive_dir=moved)
        [(url,)] = self.query("SELECT url FROM files", moved)
        self.assertTrue(url.startswith("file://") and "/moved/_files/" in url, url)

    # rebuild

    def test_rebuild_keeps_the_old_index_when_a_run_json_is_bad(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-1-x")
        self.stub_gh()
        self.artifact(r, "PROJ-1", "PLAN.md", "zebra")
        self.ok(r, "add")
        run_json = os.path.join(self.arch, "me/shop/PROJ-1/RUN.json")
        for bad in ("{broken", "[]", '{"commits": [{"sha": "x"}]}'):
            with open(run_json, "w") as f:
                f.write(bad)
            p = self.run_archive(r, "rebuild")
            self.assertEqual(p.returncode, 1, bad)
            self.assertIn(run_json, p.stderr)
            self.assertIn("PLAN.md", self.ok(r, "search", "zebra"))
            self.assertEqual([f for f in os.listdir(self.arch) if f.endswith(".new")], [])

    def test_rebuild_skips_dot_folders_but_keeps_dot_and_underscore_names_below_them(self):
        r = self.repo("r", "git@github.com:me/.github.git", branch="feature/_followup")
        self.stub_gh()
        self.artifact(r, "_followup", "PLAN.md", "quokka")
        self.ok(r, "add")
        os.makedirs(os.path.join(self.arch, ".git/objects/ab"))
        self.ok(r, "rebuild")
        self.assertEqual(self.query("SELECT repo, task FROM runs"), [("me/.github", "_followup")])
        self.assertIn("quokka", self.ok(r, "search", "quokka"))

    # names and paths

    def test_unusable_task_and_owner_names_are_refused(self):
        self.stub_gh()
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/x")
        self.assertEqual(self.run_archive(r, "add", "--task", "../x").returncode, 1)
        for remote in ("../remote.git", "git@github.com:_files/x.git"):
            r = self.repo(f"r{len(remote)}", remote, branch="feature/x")
            p = self.run_archive(r, "add")
            self.assertEqual(p.returncode, 1, remote)
            self.assertIn("Can't file this repo", p.stderr)
        self.assertFalse(os.path.exists(self.arch))

    def test_a_source_that_overlaps_the_archive_is_refused_without_writing(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-1-x")
        self.stub_gh()
        self.artifact(r, "PROJ-1", "PLAN.md", "plan")
        inner = os.path.join(r, ".dev-flow/PROJ-1/inner")
        p = self.run_archive(r, "add", "--archive", inner)
        self.assertEqual(p.returncode, 1)
        self.assertIn("overlap", p.stderr)
        self.assertEqual(os.listdir(os.path.join(r, ".dev-flow/PROJ-1")), ["PLAN.md"])

    def test_an_existing_run_needs_force(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-1-x")
        self.stub_gh()
        self.artifact(r, "PROJ-1", "PLAN.md", "plan")
        self.ok(r, "add")
        self.assertEqual(self.run_archive(r, "add").returncode, 3)

    # --force and gh

    def test_force_keeps_the_earlier_pr_commits_and_files(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-1-x")
        self.artifact(r, "PROJ-1", "s.png", b"\0bin")
        self.stub_gh("pr", {"number": 7, "title": "T", "url": "https://github.com/me/shop/pull/7", "body": "b",
                            "state": "OPEN", "headRefName": "feature/PROJ-1-x",
                            "commits": [{"oid": "abc", "messageHeadline": "c1", "messageBody": ""}]})
        self.ok(r, "add")
        shutil.rmtree(os.path.join(r, ".dev-flow"))
        self.stub_gh("none")
        self.ok(r, "add", "--task", "PROJ-1", "--force")
        self.assertEqual(self.query("SELECT pr_number FROM runs"), [(7,)])
        self.assertEqual(self.query("SELECT sha FROM commits"), [("abc",)])
        self.assertEqual(len(self.query("SELECT * FROM files")), 1)

    def test_force_without_a_pr_keeps_earlier_commits_after_a_merge(self):
        r = self.repo("r", branch="feature/C-1")  # local-only
        self.artifact(r, "C-1", "PLAN.md", "plan")
        self.ok(r, "add")
        self.git(r, "switch", "-q", "main")
        self.git(r, "merge", "-q", "feature/C-1")
        self.ok(r, "add", "--task", "C-1", "--force")
        self.assertEqual(len(self.query("SELECT sha FROM commits")), 1)

    def test_a_failing_gh_stops_without_touching_the_record(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-1-x")
        self.stub_gh()
        self.artifact(r, "PROJ-1", "PLAN.md", "plan")
        self.ok(r, "add")
        before = open(os.path.join(self.arch, "me/shop/PROJ-1/RUN.json")).read()
        self.stub_gh("fail")
        p = self.run_archive(r, "add", "--force")
        self.assertEqual(p.returncode, 1)
        self.assertIn("HTTP 502", p.stderr)
        self.assertEqual(open(os.path.join(self.arch, "me/shop/PROJ-1/RUN.json")).read(), before)

    def test_missing_gh_is_a_one_line_error(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/x")
        p = self.run_archive(r, "add")
        self.assertEqual(p.returncode, 1)
        self.assertEqual(p.stderr.strip(), "archive needs the gh CLI to read the PR, and it isn't installed.")

    # remotes and branches

    def test_remote_choice_upstream_then_sole_then_origin(self):
        self.stub_gh()
        r = self.repo("sole")
        self.git(r, "remote", "add", "work", "git@github.com:org/thing.git")
        self.git(r, "switch", "-qc", "feature/A-1")
        self.git(r, "commit", "-q", "--allow-empty", "-m", "a")
        self.assertIn("org/thing/A-1", self.ok(r, "add"))
        r = self.repo("two", "git@github.com:me/fork.git")
        self.git(r, "remote", "add", "upstream", "git@github.com:org/real.git")
        self.git(r, "switch", "-qc", "feature/A-2")
        self.git(r, "config", "branch.feature/A-2.remote", "upstream")
        self.git(r, "commit", "-q", "--allow-empty", "-m", "b")
        self.assertIn("org/real/A-2", self.ok(r, "add"))

    def test_a_non_github_remote_archives_without_a_pr(self):
        r = self.repo("r", "git@gitlab.com:grp/proj.git", branch="feature/A-3")
        self.stub_gh("nohost")
        self.assertIn("PR: none · commits: 1", self.ok(r, "add"))

    def test_commits_are_counted_from_the_remote_default_branch(self):
        self.stub_gh()
        up = os.path.join(self.tmp, "up.git")
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", up], env=self.env, check=True)
        work = self.repo("work", up)
        self.git(work, "push", "-q", "origin", "main")
        other = os.path.join(self.tmp, "other")
        self.git(self.tmp, "clone", "-q", up, other)
        self.git(other, "commit", "-q", "--allow-empty", "-m", "someone else")
        self.git(other, "push", "-q", "origin", "main")
        self.git(work, "fetch", "-q")
        self.git(work, "remote", "set-head", "origin", "-a")
        self.git(work, "switch", "-qc", "feature/B-1", "origin/main")
        self.git(work, "commit", "-q", "--allow-empty", "-m", "the run")
        self.git(work, "remote", "set-url", "origin", "git@github.com:me/bee.git")
        self.ok(work, "add")
        self.assertEqual(self.query("SELECT subject FROM commits"), [("the run",)])

    def test_default_branch_with_a_remote_and_no_pr_exits_4_but_local_only_archives(self):
        self.stub_gh()
        r = self.repo("remote", "git@github.com:me/shop.git", default="master")
        self.assertEqual(self.run_archive(r, "add", "--task", "x").returncode, 4)
        r = self.repo("local")
        self.artifact(r, "thing", "PLAN.md", "plan")
        self.assertIn("local/local/thing", self.ok(r, "add", "--task", "thing"))

    def test_no_pr_archives_artifacts_on_the_default_branch_without_calling_gh(self):
        r = self.repo("r", "git@github.com:me/shop.git")  # no gh stub on PATH: a call would fail
        self.artifact(r, "OLD-1", "PLAN.md", "plan")
        self.assertEqual(self.run_archive(r, "add", "--no-pr").returncode, 1)  # needs --task
        self.assertIn("PR: none", self.ok(r, "add", "--no-pr", "--task", "OLD-1"))
        self.assertEqual(self.query("SELECT repo, task, pr_number FROM runs"), [("me/shop", "OLD-1", None)])
        self.assertEqual(self.run_archive(r, "add", "--no-pr", "--pr", "3", "--task", "OLD-1").returncode, 64)

    def test_subject_only_commits_are_all_recorded(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-1-x")
        self.stub_gh()
        self.git(r, "commit", "-q", "--allow-empty", "-m", "subject only")
        self.git(r, "commit", "-q", "--allow-empty", "-m", "with body", "-m", "the body")
        self.ok(r, "add")
        self.assertEqual(len(self.query("SELECT sha FROM commits")), 3)

    def test_add_from_a_subdirectory_finds_the_artifacts(self):
        r = self.repo("r", "git@github.com:me/shop.git", branch="feature/PROJ-1-x")
        self.stub_gh()
        self.artifact(r, "PROJ-1", "PLAN.md", "plan")
        os.makedirs(os.path.join(r, "pkg"))
        self.assertIn("copied from", self.ok(os.path.join(r, "pkg"), "add"))

    # exits

    def test_usage_errors_and_missing_archives(self):
        self.assertEqual(self.run_archive(self.tmp, "search").returncode, 64)
        missing = os.path.join(self.tmp, "nope")
        self.assertEqual(self.run_archive(self.tmp, "search", "x", archive_dir=missing).returncode, 2)
        self.assertFalse(os.path.exists(missing))


class VerdictTest(unittest.TestCase):
    def verdict(self, text):
        with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False) as f:
            f.write(text)
        self.addCleanup(os.remove, f.name)
        return archive.read_verdict(f.name)

    def test_verdict_forms(self):
        cases = {
            "## Verdict\n\ncouldn’t-verify — x": "couldn't-verify",
            "## Verdict: **falsified**": "falsified",
            "**Final verdict: verified**": "verified",
            "## Verdict (pass 2)\nverified": "verified",
            "# Final-gate verdict\n## Verdict\nfalsified\n## Verdict\nverified": "falsified",
            "## Previous verdict: verified\n\n## Verdict\nfalsified": "falsified",
            "## Verdict history: verified\n\n## Verdict\nfalsified": "falsified",
            "# No heading here\nverified": None,
        }
        for text, expected in cases.items():
            self.assertEqual(self.verdict(text), expected, text)

    def test_task_from_branch(self):
        self.assertEqual(archive.task_from_branch("feature/PROJ-12-x"), "PROJ-12")
        self.assertEqual(archive.task_from_branch("feature/foo/bar"), "foo-bar")


if __name__ == "__main__":
    unittest.main()
