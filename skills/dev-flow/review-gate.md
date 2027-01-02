# REVIEW gate layout

Read by `/dev-flow` step 10, when the gate is presented. Each item is a line or a short list, with a
blank line between items. In this order:

1. **`# ⏸ REVIEW gate: <task>`**, then **what this was meant to do** — one line, from the plan or
   ticket.
2. **The verdict** — `VERIFICATION.md`'s verdict and what it rests on, in a line or two. Name, never
   count, any unresolved or accepted-gap criterion and any criterion already met at `base`.
3. **Rollback, only when it isn't routine** — `VERIFICATION.md`'s `## Rollback` when the revert is
   `not clean`, or it leaves behind more than rows written in the meantime (a dropped table, a
   deploy, a consumer that has read the new shape). Otherwise omit it; the PR carries it.
4. **Where to read** — `VERIFICATION.md`'s `## Where to read`, carried across as written. When its
   Scope reads `mutation: since <sha>`, add each mutation survivor and each `not mutated:` target
   (other than `unchanged since`) an earlier attempt listed whose code and covering tests
   `git diff <that attempt's HEAD> HEAD` leaves untouched, marked as carried from that attempt.
5. **Check by hand** — `PLAN.md`'s `## Checked by hand` and any criterion nobody could verify, each
   with what would settle it. Omit when none.
6. **Findings** — step 7's `/simplify` commits counted in a line, naming any extraction dropped as a
   scope breach; then step 8's: the fixed ones counted with their commits and `/security-review`'s result
   (or **not run**), in a line; then each false-positive, out-of-scope or declined one in a line of
   its own, with its reason. Then each unapproved change the human accepted or you took out, a line
   each. Then each test fix applied at audit, from `ACCEPTANCE_TESTS.md`'s
   `## Fixed at audit`, a line each.
7. **Diff** — the commit count and `git diff <base>..HEAD`, with an offer to open it. Never pasted.
8. **Repo facts** — first presentation only, one line: how many lines in `ENVIRONMENT.md` would hold
   for any task in this repo (a command that reaches live data, a test already failing on the
   default branch, a setup step the docs leave out) and aren't in its CLAUDE.md. Never a credential.
   Omit when none. Adding them is the human's call: don't edit CLAUDE.md.

Close with one line: nothing is pushed; approve, or say what to change, or run `/debrief teach-back`
to explain the change back first.

**Round n.** After a change asked for at the gate, present it again as `(round <n>)`: what changed
since the last round (the commits, and the increment review's result, or that the change was small
enough not to need one), the new verdict, its `## Where to read` with item 4's carried entries, and
the increment's diff. Repeat other items only where they changed.
