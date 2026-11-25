#!/usr/bin/env python3
"""Archive a finished run and search the archive.

The folders under <archive>/<repo>/<task>/ are the record; <archive>/archive.db is
an index built from them, so `rebuild` can always recreate it.

Usage:
  archive.py add [--task NAME] [--src DIR] [--pr NUMBER] [--force] [--archive DIR]
  archive.py rebuild [--archive DIR]
  archive.py search TERM... [--repo NAME] [--limit N] [--archive DIR]

The archive dir is --archive, else `git config dev-flow.archiveDir`.
"""

import argparse
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
from datetime import datetime, timezone

DB_NAME = "archive.db"
TEXT_SUFFIXES = (".md", ".txt")
KEY = re.compile(r"[A-Z][A-Z0-9]+-[0-9]+")
TYPE_PREFIX = re.compile(r"^(feature|fix|hotfix|release|refactor|perf|test|docs|chore|ci|feat)/")
VERDICT = re.compile(r"\b(couldn[’']t-verify|falsified|verified)\b", re.I)
# "## Verdict", "## Overall verdict: …", "**Final verdict: …**" — verdict as the heading's first word or second.
VERDICT_HEADING = re.compile(r"^(#{1,6}\s+|\*\*)(\w+\s+)?verdict\b", re.I)

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
  repo TEXT, task TEXT, branch TEXT, pr_number INTEGER, pr_url TEXT, pr_title TEXT,
  pr_state TEXT, verdict TEXT, archived_at TEXT, PRIMARY KEY (repo, task));
CREATE TABLE IF NOT EXISTS commits (repo TEXT, task TEXT, sha TEXT, subject TEXT, body TEXT);
CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(
  repo UNINDEXED, task UNINDEXED, file UNINDEXED, body, tokenize = 'porter unicode61');
"""


def run(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True)
    return p.stdout.strip() if p.returncode == 0 else None


def die(msg, code=1):
    print(msg, file=sys.stderr)
    sys.exit(code)


def archive_dir(arg):
    path = arg or run(["git", "config", "--get", "dev-flow.archiveDir"])
    if not path:
        die("No archive dir: pass --archive, or set one with\n"
            "  git config --global dev-flow.archiveDir <path>", 2)
    path = os.path.expanduser(path)
    os.makedirs(path, exist_ok=True)
    return path


def connect(archive):
    db = sqlite3.connect(os.path.join(archive, DB_NAME))
    db.executescript(SCHEMA)
    return db


def repo_name():
    url = run(["git", "remote", "get-url", "origin"])
    if url:
        return re.sub(r"\.git$", "", url.rstrip("/")).split("/")[-1].split(":")[-1]
    top = run(["git", "rev-parse", "--show-toplevel"])
    if not top:
        die("Not inside a git repository.")
    return os.path.basename(top)


def task_from_branch(branch):
    m = KEY.search(branch)
    return m.group(0) if m else TYPE_PREFIX.sub("", branch).replace("/", "-")


def pr_info(number):
    fields = "number,title,url,body,state,headRefName,commits"
    out = run(["gh", "pr", "view"] + ([str(number)] if number else []) + ["--json", fields])
    return json.loads(out) if out else None


def branch_commits():
    base = run(["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"]) or "main"
    out = run(["git", "log", "--format=%H%x1f%s%x1f%b%x1e", base + "..HEAD"])
    commits = []
    for rec in (out or "").split("\x1e"):
        parts = rec.strip("\n").split("\x1f")
        if len(parts) == 3:
            commits.append({"sha": parts[0], "subject": parts[1], "body": parts[2].strip()})
    return commits


def read_verdict(folder):
    path = os.path.join(folder, "VERIFICATION.md")
    if not os.path.isfile(path):
        return None
    lines = open(path, encoding="utf-8", errors="replace").read().splitlines()
    headings = [i for i, line in enumerate(lines) if VERDICT_HEADING.match(line.strip())]
    if not headings:
        return None
    # The last heading is the current pass. Its verdict is on the heading line, else the next non-blank line.
    i = headings[-1]
    after = lines[i][lines[i].lower().index("verdict") + 7:]
    following = next((l for l in lines[i + 1:] if l.strip()), "")
    m = VERDICT.search(after) or VERDICT.search(following)
    return m.group(0).lower().replace("’", "'") if m else None


def index_task(db, archive, repo, task):
    folder = os.path.join(archive, repo, task)
    for table in ("runs", "commits", "docs"):
        db.execute(f"DELETE FROM {table} WHERE repo = ? AND task = ?", (repo, task))

    meta = {}
    meta_path = os.path.join(folder, "RUN.json")
    if os.path.isfile(meta_path):
        meta = json.load(open(meta_path, encoding="utf-8"))
    pr = meta.get("pr") or {}
    archived_at = meta.get("archived_at") or datetime.fromtimestamp(
        os.path.getmtime(folder), timezone.utc).isoformat(timespec="seconds")
    db.execute("INSERT INTO runs VALUES (?,?,?,?,?,?,?,?,?)",
               (repo, task, meta.get("branch"), pr.get("number"), pr.get("url"),
                pr.get("title"), pr.get("state"), read_verdict(folder), archived_at))

    commits = meta.get("commits") or []
    db.executemany("INSERT INTO commits VALUES (?,?,?,?,?)",
                   [(repo, task, c["sha"], c["subject"], c["body"]) for c in commits])
    # One doc for the run itself, so the task key, branch and PR title are searchable too.
    head = f"task: {task}\nbranch: {meta.get('branch') or ''}\nPR: {pr.get('title') or ''} {pr.get('url') or ''}"
    text = "\n\n".join([head] + [f"{c['sha'][:7]} {c['subject']}\n{c['body']}" for c in commits])
    db.execute("INSERT INTO docs VALUES (?,?,?,?)", (repo, task, "run", text))

    for root, _, files in os.walk(folder):
        for name in sorted(files):
            if name.endswith(TEXT_SUFFIXES):
                path = os.path.join(root, name)
                body = open(path, encoding="utf-8", errors="replace").read()
                db.execute("INSERT INTO docs VALUES (?,?,?,?)",
                           (repo, task, os.path.relpath(path, folder), body))


def cmd_add(args):
    archive = archive_dir(args.archive)
    repo = repo_name()
    pr = pr_info(args.pr)
    branch = (pr or {}).get("headRefName") or run(["git", "branch", "--show-current"]) or ""
    task = args.task or task_from_branch(branch)
    if not task:
        die("Couldn't name the task from the branch; pass --task.")
    src = args.src or os.path.join(".dev-flow", task)
    has_src = os.path.isdir(src)
    if args.src and not has_src:
        die(f"--src {src} is not a directory.")

    if pr:
        commits = [{"sha": c["oid"], "subject": c["messageHeadline"],
                    "body": c.get("messageBody", "").strip()} for c in pr["commits"]]
    else:
        commits = branch_commits()
    if not (pr or commits or has_src):
        die("Nothing to archive: no PR, no commits ahead of base, no .dev-flow folder.")

    dest = os.path.join(archive, repo, task)
    if os.path.isdir(dest) and not args.force:
        listing = "\n".join("  " + f for f in sorted(os.listdir(dest)))
        die(f"{dest} already exists:\n{listing}\nRe-run with --force to overwrite.", 3)

    os.makedirs(dest, exist_ok=True)
    if has_src:
        shutil.copytree(src, dest, dirs_exist_ok=True)
    if pr:
        with open(os.path.join(dest, "PR.md"), "w", encoding="utf-8") as f:
            f.write(f"# {pr['title']}\n\n{pr['url']} ({pr['state'].lower()})\n\n{pr['body']}\n")
    meta = {
        "repo": repo, "task": task, "branch": branch,
        "pr": {k: pr[k] for k in ("number", "url", "title", "state")} if pr else None,
        "commits": commits,
        "archived_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    with open(os.path.join(dest, "RUN.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    db = connect(archive)
    index_task(db, archive, repo, task)
    db.commit()
    print(f"Archived {repo}/{task} -> {dest}")
    print(f"  artifacts: {'copied from ' + src if has_src else 'none'}"
          f" · PR: {pr['url'] if pr else 'none'} · commits: {len(commits)}")


def cmd_rebuild(args):
    archive = archive_dir(args.archive)
    path = os.path.join(archive, DB_NAME)
    if os.path.exists(path):
        os.remove(path)
    db = connect(archive)
    for repo in sorted(os.listdir(archive)):
        repo_dir = os.path.join(archive, repo)
        if repo.startswith((".", "_")) or not os.path.isdir(repo_dir):
            continue
        for task in sorted(os.listdir(repo_dir)):
            if not task.startswith((".", "_")) and os.path.isdir(os.path.join(repo_dir, task)):
                index_task(db, archive, repo, task)
    db.commit()
    counts = [db.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in ("runs", "commits", "docs")]
    print(f"Rebuilt {path}: {counts[0]} runs, {counts[1]} commits, {counts[2]} docs")


def cmd_search(args):
    archive = archive_dir(args.archive)
    db = connect(archive)
    # Quote each term as a phrase so keys like PROJ-1234 aren't read as FTS5 operators.
    query = " ".join('"' + t.replace('"', '""') + '"' for t in args.terms)
    sql = ("SELECT d.repo, d.task, d.file, r.verdict, r.pr_url, "
           "snippet(docs, 3, '[', ']', '…', 12) FROM docs d "
           "LEFT JOIN runs r ON r.repo = d.repo AND r.task = d.task "
           "WHERE docs MATCH ?" + (" AND d.repo = ?" if args.repo else "") +
           " ORDER BY bm25(docs) LIMIT ?")
    params = [query] + ([args.repo] if args.repo else []) + [args.limit]
    rows = db.execute(sql, params).fetchall()
    if not rows:
        print("No matches.")
    for repo, task, file, verdict, pr_url, snip in rows:
        extra = " · ".join(x for x in (verdict, pr_url) if x)
        print(f"{repo}/{task}/{file}" + (f"  ({extra})" if extra else ""))
        print("  " + " ".join(snip.split()))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("add")
    a.add_argument("--task")
    a.add_argument("--src")
    a.add_argument("--pr")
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
