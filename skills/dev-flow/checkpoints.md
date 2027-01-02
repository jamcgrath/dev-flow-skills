# Checkpoints

Read by `/dev-flow` when one of these checkpoints fires. The trigger stays in `SKILL.md`; this
file holds what to do once it has.

## Audit gap (step 6)

The audit tags each fix it proposes `auto` (it changes no criterion or expected value) or `ask`.
Where the table says ask, use AskUserQuestion, naming the flagged criteria — for an unsatisfiable
test or a conflicted criterion, with the audit's demonstration; for an under-covered one, with the
skipped case and why it could come out differently:

| Finding | Pause? | Options |
|---|---|---|
| `inadequate`, `under-covered` or an assertion hole, fix tagged `auto` | no | apply it — one round, below |
| `inadequate` — passes vacuously at `base`, fix tagged `ask` | ask | **Strengthen the tests first** · **Already met** · **Proceed anyway** |
| `unsatisfiable` — no conforming build can pass it | ask | **Rewrite or retire them first** · **Proceed anyway** |
| `conflicted` — the approved plan can't meet the criterion as written | ask | **Change the approach** · **Reword the criterion** · **Accept the gap** |
| `under-covered` — a skipped case whose expected value the criterion doesn't settle, fix tagged `ask` | ask | **Add the case** · **Narrow the criterion** · **Leave it untested** |
| `under-covered` — the expected value is settled, but no test here can reach the case | no | announce and proceed; `/verify-build` tries it |
| `weak` — red only by absence | no | announce and proceed |
| an assertion hole, fix tagged `ask` | no | announce and proceed |
| `not run — reaches live data` | no | announce and proceed |

- **Auto fixes — one round.** Ask first about whatever the table says to ask, then hand the `auto`
  fixes and whatever the human sent back to `/author-acceptance-tests` in one pass, naming each fix
  in a line as it lands; it re-records `base` as for a strengthen, below. Before re-auditing,
  record each applied fix under `## Fixed at audit` in `ACCEPTANCE_TESTS.md` (the test, the fix in
  a line, the strengthen commit). Re-audit as a new
  fresh subagent; after that, nothing is applied automatically: a test still `inadequate` or
  `unsatisfiable`, or a criterion still `conflicted` or `under-covered` where the table says ask, is
  asked about with the options above unless the human already settled that case, and a hole or any
  other skipped case still open is announced.

- **Strengthen / rewrite / retire:** hand the flagged tests back to `/author-acceptance-tests`.
  It re-commits them and **re-records the new sha as `base`**; then re-run `/audit-tests` as a
  new fresh subagent. Never strengthen an unsatisfiable test: rewrite it into a form a conforming
  build can meet, or retire it and carry the criterion unverified.
- **Conflicted criterion:** settle it in `PLAN.md` before the build, since every later step reads the
  criteria there. *Change the approach* edits the approach; *Reword the criterion* edits its numbered
  line to the wording the human chose; *Accept the gap* records the input or value that won't be met
  under `## Accepted conflicts — not criteria`, and the rest of the criterion stands. A test that now
  asserts the wrong thing, or a changed criterion with no test for the change, goes back to
  `/author-acceptance-tests` and is re-audited as above.
- **Under-covered criterion:** *Add the case* takes the expected value from the human's answer; write
  it into the criterion's line in `PLAN.md`, then hand the case to `/author-acceptance-tests`.
  *Narrow the criterion* edits that line to the wording the human chose. *Leave it untested* changes
  nothing: the criterion still covers the case, so `/verify-build` tries it and can falsify on it.
- **Already met:** the test passes because the behaviour already exists at `base`. Record the
  criterion under `## Already met at base` in `ACCEPTANCE_TESTS.md`.
- **Proceed anyway:** record the criteria under `## Accepted at audit` in `ACCEPTANCE_TESTS.md`.
- More than one kind at once → one AskUserQuestion, and one re-author pass for whatever is handed
  back.
- **No pause:** announce in one line and **name** the criteria rather than counting them
  ("`<criterion>` is weak — red by absence only"); more than three → name three and give a count
  for the rest.

## Unapproved changes (step 8)

Two kinds, each named with the input or state that shows it:
- **A shortfall** — a case a criterion takes in where the build doesn't meet it. "Rare", "inaudible"
  or "only in a race" describes a shortfall; it doesn't excuse one.
- **An extra change** — something a user or a caller would get differently from `base` that no
  criterion, plan item or approved amendment asks for. For each existing function, setting, query or
  style the diff edits, ask what everything else that uses it now gets. A refactor that behaves the
  same isn't one, and nor is an internal choice the plan left open.

Leave out anything already under `PLAN.md`'s `## Accepted conflicts — not criteria` or `## Non-goals —
not criteria`, and anything out of scope that was there at `base`. Leave out too what has already been
decided in this run: a change the human asked for or chose, at the REVIEW gate or any checkpoint, and
the fix for a finding triaged **actionable** at step 8. That covers the change itself, not a side effect
it has elsewhere.

**Settle what needs no human.** Close a shortfall when the fix stays inside the approved approach, and
take out an extra change nothing in the plan needs. `/commit` each, review the increment when it's
substantial (step 8's round 2+), and give each a line at the REVIEW gate.

**Ask about the rest**, via AskUserQuestion, one question each: what happens, on what input, and what
the criterion says or `base` did.
> - **Fix it** — meet the criterion, or restore what `base` did, naming what that costs.
> - **Accept it** — keep the build as it is. Record the case under `PLAN.md`'s `## Accepted conflicts —
>   not criteria` with who accepted it and when, so `/verify-build` reads it as an exemption.

Only the human's answer puts a line there; never write one yourself to get past verification.

## Verify-build failure (step 9)

`falsified` or `couldn't-verify` → ask via AskUserQuestion:
> "verify-build could not confirm the change: `<one-line reason>`. How do you want to proceed?"
> - **Retry the build** — hand the named criteria back to the builder as a fix task (same `base`),
>   fixed as a class (below), then spawn a new `/verify-build`.
> - **Amend the test** — *only* when the defect is in the test: a bad regex, an assertion pinned to
>   a value this task legitimately changes, a prior task's protected test this change contradicts.
>   Commit the test change on its own and record the amendment as at step 8, `base` unchanged, with
>   `Changes ONLY:` precise enough that `/verify-build` can fail the diff against it. Then spawn a
>   new `/verify-build`.
> - **Proceed to the gate with the gap noted** — carry the verdict to the REVIEW gate as it stands.
> - **Abandon** — stop and report why. No PR.
> - **Rethink the fix** — in place of *Retry the build*, once the same criterion has failed twice.
> - **Start over** — only when a failure repeats on a wrong premise; see *Start over* below.

**A retry fixes the class, not the input that failed.** The verifier reports the cases it found, not
all there are. Before changing code, list the other inputs, states and routes that could break the
same criterion, and try each against the build. Fix every one that fails, within the approved scope,
with a test for each in an unprotected file. The fix's Decision Log names what was tried.

No retry budget — each retry is the human's choice. Order the options to fit the verdict:
- **Unsatisfiable test** → lead with *Amend*, and put the test and the proof that no conforming
  build passes it in the question.
- **Any other `couldn't-verify` where the build is not implicated** — a criterion the verifier
  couldn't reach → lead with *Proceed*, naming the criterion and what would check it.
- **Two `falsified` passes in a row, or the same criterion falsified twice** → before offering
  another retry, read the archived verdicts, write down the one assumption both builds shared and
  where it came from (the code, the plan, or something from before the flow), and make an
  observation that would come out differently if it were false. Put both in the question.
- **The same criterion falsified twice, even by a different cause** → also lead with **Rethink
  the fix**: a different approach to that criterion, not another case patched, reviewed as an
  increment. When the observation above shows the assumption wrong, add **Start over** and lead with
  that instead.

A retry that only fixes the named criteria needs no second review; for one that reworks materially
more, say so and re-review the increment before the gate (step 8's round 2+).

## Start over (steps 8 and 9)

Offered only when a failure repeats (the same criterion fails a second verification, or a review
finding returns after its fix) and the assumption behind both attempts is wrong. A rebuild on that
premise fails the same way, and one in this session still carries the failed attempt, so the flow
stops instead:

1. Write `.dev-flow/<task>/RESTART.md`: the wrong premise; where it came from — the code, the plan,
   or before the flow (the task as given, an analysis earlier in the conversation, a brief); what
   showed it wrong; and the corrected reading.
2. Commit any uncommitted work to the branch as it stands, so nothing is lost. Move the task's
   other artifacts into `.dev-flow/<task>/attempt-<n>/`. Rename the branch to `<branch>-attempt-<n>`
   and switch to the default branch, so the new run can take the name. Nothing is deleted.
3. Stop, with no PR. Tell the human to start a fresh session and run `/dev-flow` on the corrected
   task, giving `<task>` and the path to `RESTART.md` to pass in, since a run without a ticket key
   picks its own slug. That run reads `RESTART.md` at step 3 and plans from scratch.
