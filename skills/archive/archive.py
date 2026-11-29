#!/usr/bin/env python3
"""Archive a finished run and search the archive.

The folders under <archive>/<owner>/<repo>/<task>/ are the record; <archive>/archive.db
is an index built from them, so `rebuild` can always recreate it.

Usage:
  archive.py add [--task NAME] [--src DIR] [--pr NUMBER | --no-pr] [--force] [--archive DIR]
  archive.py rebuild [--archive DIR]
  archive.py search TERM... [--repo NAME] [--limit N] [--archive DIR]

The archive dir is --archive, else `git config dev-flow.archiveDir`.
"""

import argparse
import codecs
import json
import os
import pathlib
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

DB_NAME = "archive.db"
FILES_DIR = "_files"
META = ("RUN.json", "PR.md")  # written by add, never copied from the source
KEY = re.compile(r"[A-Z][A-Z0-9]+-[0-9]+")
TYPE_PREFIX = re.compile(r"^(feature|fix|hotfix|release|refactor|perf|test|docs|chore|ci|feat)/")
VERDICT = re.compile(r"\b(couldn[’']t-verify|falsified|verified)\b", re.I)
ATTEMPT = re.compile(r"^VERIFICATION\.attempt-\d+\.md$")
CANONICAL_HEADING = re.compile(r"^#{1,6}\s+verdict\s*(?:$|[:(—–-])", re.I)
# "## Overall verdict: …", "**Final verdict: …**" — verdict as the heading's first word or second.
VERDICT_HEADING = re.compile(r"^(#{1,6}\s+|\*\*)(\w+\s+)?verdict\b", re.I)

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
  repo TEXT, task TEXT, branch TEXT, pr_number INTEGER, pr_url TEXT, pr_title TEXT,
  pr_state TEXT, verdict TEXT, archived_at TEXT, PRIMARY KEY (repo, task));
CREATE TABLE IF NOT EXISTS commits (repo TEXT, task TEXT, sha TEXT, subject TEXT, body TEXT);
CREATE TABLE IF NOT EXISTS files (repo TEXT, task TEXT, path TEXT, url TEXT, bytes INTEGER);
CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(
  repo UNINDEXED, task UNINDEXED, file, body, tokenize = 'porter unicode61');
"""


class Parser(argparse.ArgumentParser):
    def error(self, message):  # usage errors get their own code; 2 means "no archive dir"
        self.print_usage(sys.stderr)
        die(f"archive.py: {message}", 64)


def run(cmd):
    """Returns (ok, stdout, stderr), with stdout unstripped."""
    try:
        p = subprocess.run(cmd, capture_output=True, text=True)
    except FileNotFoundError:
        return False, "", f"{cmd[0]}: not found"
    return p.returncode == 0, p.stdout, p.stderr.strip()


def out(cmd):
    ok, stdout, _ = run(cmd)
    return stdout.strip() if ok else None


def die(msg, code=1):
    print(msg, file=sys.stderr)
    sys.exit(code)


def archive_dir(arg, create=False):
    """The archive's absolute path. add creates it only once its checks pass."""
    path = arg or out(["git", "config", "--get", "dev-flow.archiveDir"])
    if not path:
        die("No archive dir: pass --archive, or set one with\n"
            "  git config --global dev-flow.archiveDir <path>", 2)
    path = os.path.realpath(os.path.expanduser(path))
    if not create and not os.path.isdir(path):
        die(f"No archive at {path} yet: archive a run with add first.", 2)
    return path


def connect(path):
    db = sqlite3.connect(path)
    db.executescript(SCHEMA)
    return db


def remote_name():
    """The branch's upstream remote, else the sole remote, else origin, else None."""
    branch = out(["git", "branch", "--show-current"])
    upstream = branch and out(["git", "config", "--get", f"branch.{branch}.remote"])
    remotes = (out(["git", "remote"]) or "").split()
    if upstream and upstream in remotes:
        return upstream
    if len(remotes) == 1:
        return remotes[0]
    return "origin" if "origin" in remotes else None


def repo_id(remote):
    """owner/repo from the remote's URL, else local/<dir name>."""
    url = remote and out(["git", "remote", "get-url", remote])
    if url:
        owner, name = re.split(r"[/:]", re.sub(r"\.git$", "", url.rstrip("/")))[-2:]
    else:
        top = out(["git", "rev-parse", "--show-toplevel"])
        if not top:
            die("Not inside a git repository.")
        owner, name = "local", os.path.basename(top)
    if not (valid_name(owner) and valid_name(name)) or owner.startswith(".") or owner == FILES_DIR:
        die(f"Can't file this repo under {owner}/{name}: pass a different remote or archive from a clone.")
    return f"{owner}/{name}"


def run_folder(archive, repo, task):
    return os.path.join(archive, *repo.split("/"), task)


def task_from_branch(branch):
    m = KEY.search(branch)
    return m.group(0) if m else TYPE_PREFIX.sub("", branch).replace("/", "-")


def valid_name(name):
    return bool(name) and name not in (".", "..") and "/" not in name and "\\" not in name


def pr_info(number):
    """The PR as JSON, or None when the branch has none. Any other gh failure stops."""
    if not shutil.which("gh"):
        die("archive needs the gh CLI to read the PR, and it isn't installed.")
    fields = "number,title,url,body,state,headRefName,commits"
    ok, stdout, stderr = run(["gh", "pr", "view"] + ([str(number)] if number else []) + ["--json", fields])
    if ok:
        return json.loads(stdout)
    # No PR for this branch, or a remote gh can't read PRs from (not GitHub): archive without one.
    if not number and ("no pull requests found" in stderr.lower() or "known github host" in stderr.lower()):
        return None
    die(f"Couldn't read {'PR ' + str(number) if number else 'the PR'} with gh: {stderr}")


def default_branch(remote):
    """(name, ref to log against): the remote's default branch when known, else a local one."""
    if remote:
        ref = out(["git", "symbolic-ref", "--short", f"refs/remotes/{remote}/HEAD"])
        if ref:
            return ref.split("/", 1)[-1], ref
        for name in ("main", "master"):
            if out(["git", "rev-parse", "--verify", "--quiet", f"refs/remotes/{remote}/{name}"]):
                return name, f"{remote}/{name}"
    for name in ("main", "master", out(["git", "config", "--get", "init.defaultBranch"])):
        if name and out(["git", "rev-parse", "--verify", "--quiet", f"refs/heads/{name}"]):
            return name, name
    return None, None


def branch_commits(base):
    if not base:
        print("warning: no default branch found, so no commits were read", file=sys.stderr)
        return []
    ok, stdout, stderr = run(["git", "log", "-z", "--format=%H%x01%s%x01%b", f"{base}..HEAD"])
    if not ok:
        print(f"warning: git log {base}..HEAD failed, so no commits were read: {stderr}", file=sys.stderr)
        return []
    commits = []
    for rec in stdout.split("\0"):
        parts = rec.lstrip("\n").split("\x01", 2)
        if len(parts) == 3:
            commits.append({"sha": parts[0], "subject": parts[1], "body": parts[2].strip()})
    return commits


def read_verdict(path):
    if not os.path.isfile(path):
        return None
    lines = open(path, encoding="utf-8", errors="replace").read().splitlines()
    # The canonical "## Verdict" heading first; older reports may put earlier passes above or below it.
    headings = ([i for i, line in enumerate(lines) if CANONICAL_HEADING.match(line.strip())]
                or [i for i, line in enumerate(lines) if VERDICT_HEADING.match(line.strip())])
    if not headings:
        return None
    i = headings[0]
    after = lines[i][lines[i].lower().index("verdict") + 7:]
    following = next((l for l in lines[i + 1:] if l.strip()), "")
    m = VERDICT.search(after) or VERDICT.search(following)
    return m.group(0).lower().replace("’", "'") if m else None


def is_text(path):
    with open(path, "rb") as f:
        chunk = f.read(8192)
    if b"\0" in chunk:
        return False
    try:
        codecs.getincrementaldecoder("utf-8")().decode(chunk, final=False)
        return True
    except UnicodeDecodeError:
        return False


def copy_run(src, dest, archive, files_dest):
    """Copy text files to dest and the rest to files_dest. Returns the rest as {path, stored, bytes}."""
    others = []
    for root, _, names in os.walk(src):
        for name in sorted(names):
            path = os.path.join(root, name)
            rel = os.path.relpath(path, src)
            if rel in META:
                continue
            text = is_text(path)
            target = os.path.join(dest if text else files_dest, rel)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            shutil.copy2(path, target)
            if not text:
                others.append({"path": rel, "stored": os.path.relpath(target, archive),
                               "bytes": os.path.getsize(target)})
    return others


def index_task(db, archive, repo, task):
    folder = run_folder(archive, repo, task)
    for table in ("runs", "commits", "files", "docs"):
        db.execute(f"DELETE FROM {table} WHERE repo = ? AND task = ?", (repo, task))

    meta = {}
    meta_path = os.path.join(folder, "RUN.json")
    if os.path.isfile(meta_path):
        try:
            meta = json.load(open(meta_path, encoding="utf-8"))
        except ValueError as e:
            raise ValueError(f"{meta_path}: {e}") from e
    pr = meta.get("pr") or {}
    archived_at = meta.get("archived_at") or datetime.fromtimestamp(
        os.path.getmtime(folder), timezone.utc).isoformat(timespec="seconds")
    db.execute("INSERT INTO runs VALUES (?,?,?,?,?,?,?,?,?)",
               (repo, task, meta.get("branch"), pr.get("number"), pr.get("url"),
                pr.get("title"), pr.get("state"), read_verdict(os.path.join(folder, "VERIFICATION.md")),
                archived_at))

    commits = meta.get("commits") or []
    db.executemany("INSERT INTO commits VALUES (?,?,?,?,?)",
                   [(repo, task, c["sha"], c["subject"], c["body"]) for c in commits])
    # URLs come from where the archive is now, so moving it and rebuilding keeps them right.
    files = [(f["path"], pathlib.Path(archive, f["stored"]).as_uri(), f.get("bytes"))
             for f in meta.get("files") or []]
    db.executemany("INSERT INTO files VALUES (?,?,?,?,?)", [(repo, task) + f for f in files])
    # One doc for the run itself, so the task key, branch, PR title and file names are searchable too.
    head = f"task: {task}\nbranch: {meta.get('branch') or ''}\nPR: {pr.get('title') or ''} {pr.get('url') or ''}"
    text = "\n\n".join([head] + [f"{c['sha'][:7]} {c['subject']}\n{c['body']}" for c in commits]
                       + (["non-text files:\n" + "\n".join(f"{p} {u}" for p, u, _ in files)] if files else []))
    db.execute("INSERT INTO docs VALUES (?,?,?,?)", (repo, task, "run", text))

    for root, _, names in os.walk(folder):
        for name in sorted(names):
            path = os.path.join(root, name)
            rel = os.path.relpath(path, folder)
            if rel != "RUN.json" and is_text(path):
                body = open(path, encoding="utf-8", errors="replace").read()
                db.execute("INSERT INTO docs VALUES (?,?,?,?)", (repo, task, rel, body))


def cmd_add(args):
    archive = archive_dir(args.archive, create=True)
    remote = remote_name()
    repo = repo_id(remote)
    if args.no_pr and not args.task:
        die("--no-pr needs --task, since there's no PR branch to name the run from.")
    # A local-only repo has no PR to read; --no-pr archives a run whose PR can't be found.
    pr = pr_info(args.pr) if (args.pr or remote) and not args.no_pr else None
    branch = (pr or {}).get("headRefName") or out(["git", "branch", "--show-current"]) or ""
    base, base_ref = default_branch(remote)
    # With a remote, a run's branch is its own; on the default branch with no PR there's none to archive.
    if not pr and remote and branch == base and not args.no_pr:
        die(f"On {branch} with no PR, so this checkout has no branch of the run's to archive. "
            "If the run was merged, pass --pr <number>; otherwise archive from its branch.", 4)
    task = args.task or task_from_branch(branch)
    if not valid_name(task):
        die(f"Not a usable task name: {task!r}. Pass --task with a single folder name.")
    root = out(["git", "rev-parse", "--show-toplevel"]) or "."
    src = os.path.realpath(args.src or os.path.join(root, ".dev-flow", task))
    has_src = os.path.isdir(src)
    if args.src and not has_src:
        die(f"--src {src} is not a directory.")

    commits = ([{"sha": c["oid"], "subject": c["messageHeadline"], "body": c.get("messageBody", "").strip()}
                for c in pr["commits"]] if pr else branch_commits(base_ref))
    if not (pr or commits or has_src):
        die("Nothing to archive: no PR, no commits ahead of base, no .dev-flow folder.")

    dest = run_folder(archive, repo, task)
    files_dest = os.path.join(archive, FILES_DIR, repo, task)
    if has_src and any(os.path.commonpath([src, d]) in (src, d) for d in (dest, files_dest)):
        die(f"--src {src} and the archive overlap; archive somewhere outside the run folder.")
    old = {}
    if os.path.isdir(dest):
        if not args.force:
            listing = "\n".join("  " + f for f in sorted(os.listdir(dest)))
            die(f"{dest} already exists:\n{listing}\nRe-run with --force to overwrite.", 3)
        try:
            old = json.load(open(os.path.join(dest, "RUN.json"), encoding="utf-8"))
        except (OSError, ValueError):
            old = {}

    os.makedirs(dest, exist_ok=True)
    files = copy_run(src, dest, archive, files_dest) if has_src else []
    # --force keeps what this run can't provide: earlier file records still on disk, and the earlier PR.
    new_paths = {f["path"] for f in files}
    files += [f for f in old.get("files") or []
              if f["path"] not in new_paths and os.path.exists(os.path.join(archive, f.get("stored", "")))]
    if not pr and old.get("pr"):
        pr_meta, commits = old["pr"], old.get("commits") or commits
    elif not pr and not commits and old.get("commits"):
        pr_meta, commits = None, old["commits"]
    else:
        pr_meta = {k: pr[k] for k in ("number", "url", "title", "state")} if pr else None
    if pr:
        with open(os.path.join(dest, "PR.md"), "w", encoding="utf-8") as f:
            f.write(f"# {pr['title']}\n\n{pr['url']} ({pr['state'].lower()})\n\n{pr['body']}\n")
    meta = {"repo": repo, "task": task, "branch": branch if pr or not old else old.get("branch", branch),
            "pr": pr_meta, "commits": commits, "files": files,
            "archived_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    with open(os.path.join(dest, "RUN.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    db = connect(os.path.join(archive, DB_NAME))
    index_task(db, archive, repo, task)
    db.commit()
    print(f"Archived {repo}/{task} -> {dest}")
    print(f"  artifacts: {'copied from ' + src if has_src else 'none'}"
          f"{f' ({len(files)} non-text under {FILES_DIR}/)' if files else ''}"
          f" · PR: {pr_meta['url'] if pr_meta else 'none'} · commits: {len(commits)}")


def cmd_rebuild(args):
    archive = archive_dir(args.archive)
    path = os.path.join(archive, DB_NAME)
    fd, tmp = tempfile.mkstemp(dir=archive, prefix=DB_NAME + ".", suffix=".new")
    os.close(fd)
    db = connect(tmp)
    try:
        for owner in sorted(os.listdir(archive)):
            owner_dir = os.path.join(archive, owner)
            if owner == FILES_DIR or owner.startswith(".") or not os.path.isdir(owner_dir):
                continue
            for name in sorted(os.listdir(owner_dir)):
                repo_dir = os.path.join(owner_dir, name)
                if not os.path.isdir(repo_dir):
                    continue
                for task in sorted(os.listdir(repo_dir)):
                    if os.path.isdir(os.path.join(repo_dir, task)):
                        try:
                            index_task(db, archive, f"{owner}/{name}", task)
                        except (KeyError, TypeError, AttributeError) as e:
                            raise ValueError(f"{os.path.join(repo_dir, task, 'RUN.json')}: "
                                             f"unexpected shape ({e!r})") from e
        db.commit()
    except ValueError as e:
        db.close()
        os.remove(tmp)
        die(f"Rebuild stopped, and the existing index is unchanged. Fix this file and re-run:\n  {e}")
    counts = [db.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in ("runs", "commits", "docs")]
    db.close()
    os.replace(tmp, path)
    print(f"Rebuilt {path}: {counts[0]} runs, {counts[1]} commits, {counts[2]} docs")


def cmd_search(args):
    archive = archive_dir(args.archive)
    db = connect(os.path.join(archive, DB_NAME))
    # Quote each term as a phrase so keys like PROJ-1234 aren't read as FTS5 operators.
    phrases = ['"' + t.replace('"', '""') + '"' for t in args.terms]
    repo_sql = " AND (repo = ? OR substr(repo, -length(?) - 1) = '/' || ?)" if args.repo else ""
    repo_params = [args.repo] * 3 if args.repo else []
    # A run matches when every term appears somewhere in it, not necessarily in one file.
    runs = None
    for phrase in phrases:
        found = set(db.execute(f"SELECT DISTINCT repo, task FROM docs WHERE docs MATCH ?{repo_sql}",
                               [phrase] + repo_params).fetchall())
        runs = found if runs is None else runs & found
    rows = db.execute(
        "SELECT d.repo, d.task, d.file, r.verdict, r.pr_url, snippet(docs, 3, '[', ']', '…', 12) "
        "FROM docs d LEFT JOIN runs r ON r.repo = d.repo AND r.task = d.task "
        "WHERE docs MATCH ? ORDER BY bm25(docs)", [" OR ".join(phrases)]).fetchall()
    rows = [r for r in rows if (r[0], r[1]) in runs][:args.limit]
    if not rows:
        print("No matches.")
    for repo, task, file, verdict, pr_url, snip in rows:
        if ATTEMPT.match(os.path.basename(file)):
            attempt = read_verdict(os.path.join(run_folder(archive, repo, task), file))
            verdict = f"attempt: {attempt or 'no verdict'} · final: {verdict or 'none'}"
        extra = " · ".join(x for x in (verdict, pr_url) if x)
        print(f"{repo}/{task}/{file}" + (f"  ({extra})" if extra else ""))
        print("  " + " ".join(snip.split()))


def main():
    p = Parser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True, parser_class=Parser)
    a = sub.add_parser("add")
    a.add_argument("--task")
    a.add_argument("--src")
    pr_group = a.add_mutually_exclusive_group()
    pr_group.add_argument("--pr")
    pr_group.add_argument("--no-pr", action="store_true")
    a.add_argument("--force", action="store_true")
    r = sub.add_parser("rebuild")
    s = sub.add_parser("search")
    s.add_argument("terms", nargs="+")
    s.add_argument("--repo")
    s.add_argument("--limit", type=int, default=20)
    for sp in (a, r, s):
        sp.add_argument("--archive")
    args = p.parse_args()
    {"add": cmd_add, "rebuild": cmd_rebuild, "search": cmd_search}[args.cmd](args)


if __name__ == "__main__":
    main()
