---
name: archive
description: Optional step after /pr. Copies a run's .dev-flow/<task>/ artifacts, the PR body and the branch's commit messages into a central archive, one folder per owner, repo and task, and indexes them in a SQLite full-text database so past runs can be looked up across repos. Also searches that archive. Use when the user says "archive this run", "/archive", or asks to look up a past run, ticket, decision or PR in the archive.
---

# archive

Keeps a lookup-able record of finished runs. The folders under `<archive>/<owner>/<repo>/<task>/` are
the record; `<archive>/archive.db` is an index built from them, so it can always be rebuilt. The owner
and repo come from the remote's URL (the branch's upstream remote, else the sole remote, else
`origin`); a repo with no remote files under `local/`. Only text files sit in the run's folder.
Anything else (audio, images) goes to `<archive>/_files/<owner>/<repo>/<task>/`,
recorded in `RUN.json` by its path in the archive; the index gives its `file://` URL. Run as
`python3 <this skill's base directory>/archive.py <command>`.

## Archive a run

1. **Pick the task folder.** The script defaults to `.dev-flow/<task>/`, naming the task from the
   branch's key (e.g. `PROJ-1234`), else the branch slug without its type prefix. If that folder
   doesn't exist but other `.dev-flow/*` folders do, ask which one belongs to this run, or none;
   never assume a lone folder is this run's. Pass `--task` and `--src` when it differs.
2. **Run `add`** with any of `--task <name>`, `--src <dir>`, `--pr <number>`. The PR defaults to the
   current branch's; pass `--pr` once the branch is merged or gone. With no `.dev-flow` folder it
   still archives the PR body and commits. In a repo with no remote, or one `gh` can't read PRs
   from, there's no PR, and it archives the artifacts and the branch's commits.
3. **Handle the exits.**
   - **Exit 2, no archive dir** (or, for `search` and `rebuild`, nothing at that path yet): ask for
     a path. Pass it as `--archive <path>`, and offer `git config --global dev-flow.archiveDir
     <path>` so later runs find it; set it only on a yes.
   - **Exit 3, already archived:** show the listing it printed and ask before re-running with
     `--force`. It overwrites same-named files and keeps the rest, along with the earlier PR,
     commits and file records when this run can't provide them.
   - **Exit 4, on the default branch with no PR,** in a repo with a remote: this checkout has no
     branch of the run's to archive. If the run was merged, find its PR and re-run with
     `--pr <number>`; otherwise archive from the run's branch. A run whose PR can't be found
     can go in with `--no-pr --task <name>`, which archives its artifacts without a PR.
   - **Exit 1** names what went wrong: `gh` missing or failing, an unusable task name, or a source
     folder that overlaps the archive. Exit 64 is a usage error.
4. **Report** the destination and what was archived.

## Look something up

- **Text:** `search <term>...` finds runs where every term (each as a phrase, so ticket keys work)
  appears somewhere in the run, across its text artifacts, PR body, commit messages, task name,
  branch and file names. `--repo <name>` or `--repo <owner>/<name>` narrows it.
- **Structured** (verdicts, dates, per repo): query `<archive>/archive.db` with `sqlite3`. Tables:
  `runs` (repo, task, branch, pr_number, pr_url, pr_title, pr_state, verdict, archived_at),
  `commits` (repo, task, sha, subject, body), `files` (repo, task, path, url, bytes), `docs` (FTS5:
  repo, task, file, body). `repo` is `<owner>/<repo>`.
- **`rebuild`** recreates the database from the folders. Run it after moving or editing them by hand.
  It replaces the index only when every run reads cleanly; otherwise it names the bad file and
  leaves the old index as it was.

## Guards
- Never deletes a run's files from the archive or from `.dev-flow/`, and never commits or pushes.
  The index, `archive.db`, is derived and `rebuild` replaces it.
