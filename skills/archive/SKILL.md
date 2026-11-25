---
name: archive
description: Optional step after /pr. Copies a run's .dev-flow/<task>/ artifacts, the PR body and the branch's commit messages into a central archive, one folder per repo and task, and indexes them in a SQLite full-text database so past runs can be looked up across repos. Also searches that archive. Use when the user says "archive this run", "/archive", or asks to look up a past run, ticket, decision or PR in the archive.
---

# archive

Keeps a lookup-able record of finished runs. The folders under `<archive>/<repo>/<task>/` are the
record; `<archive>/archive.db` is an index built from them, so it can always be rebuilt. Run as
`python3 <this skill's base directory>/archive.py <command>`.

## Archive a run

1. **Pick the task folder.** The script defaults to `.dev-flow/<task>/`, naming the task from the
   branch's key (e.g. `PROJ-1234`), else the branch slug without its type prefix. If that folder
   doesn't exist but other `.dev-flow/*` folders do, ask which one belongs to this run, or none;
   never assume a lone folder is this run's. Pass `--task` and `--src` when it differs.
2. **Run `add`** with any of `--task <name>`, `--src <dir>`, `--pr <number>`. The PR defaults to the
   current branch's; pass `--pr` once the branch is merged or gone. With no `.dev-flow` folder it
   still archives the PR body and commits.
3. **Handle the exits.**
   - **Exit 2, no archive dir:** ask for a path. Pass it as `--archive <path>`, and offer
     `git config --global dev-flow.archiveDir <path>` so later runs find it; set it only on a yes.
   - **Exit 3, already archived:** show the listing it printed and ask before re-running with
     `--force`, which overwrites same-named files and keeps the rest.
4. **Report** the destination and what was archived.

## Look something up

- **Text:** `search <term>...` matches every term (each as a phrase, so ticket keys work) across
  artifacts, PR bodies, commit messages, task names and branches. `--repo <name>` narrows it.
- **Structured** (verdicts, dates, per repo): query `<archive>/archive.db` with `sqlite3`. Tables:
  `runs` (repo, task, branch, pr_number, pr_url, pr_title, pr_state, verdict, archived_at),
  `commits` (repo, task, sha, subject, body), `docs` (FTS5: repo, task, file, body).
- **`rebuild`** recreates the database from the folders. Run it after moving or editing them by hand.

## Guards
- Never deletes anything from the archive or from `.dev-flow/`, and never commits or pushes.
