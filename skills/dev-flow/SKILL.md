---
name: dev-flow
description: Kick off the structured dev flow for a task in one command. Routes feature vs bug, runs recon, the PLAN gate, independent acceptance tests and their audit, the build, a code-review loop, an independent verify-build, and the REVIEW gate, then opens the PR. Pauses at the two human gates and at three conditional checkpoints. Use when the user says "dev flow", "/dev-flow <task>", "run the flow", or "kick off the flow". There is no fast path; trivial work doesn't need the flow.
---

# dev-flow

The one explicit way to run the structured flow. It sequences the other skills and pauses at the
same human gates as running them by hand.

**Both gates are human, and neither is skippable.** There is no fast path: a task small enough to
want one doesn't need the flow, so do it conversationally. "Just do it" is not an instruction this
skill can honour; if the PLAN gate is unwanted, don't invoke `/dev-flow`.

```
/dev-flow <task>
  → route: feature or bug? · ticket or none? · readiness scan
  → [verify-ticket] → plan-brief (feature) | investigate-bug (bug)
  → plan → ⏸ PLAN gate
  → branch off default (if needed) · persist PLAN.md
  → author-acceptance-tests → commit (= base) → audit-tests · ⏸ audit gap
  → build + commit each change → simplify + commit
  → code-review → triage → fix + commit → re-review if substantial · ⏸ needs-decision
     · + security-review once the loop settles, when the diff touches a security surface
     · + unapproved-change check before each verify-build · ⏸ needs-decision
  → verify-build (fresh subagent) · ⏸ verify-build failure
  → ⏸ REVIEW gate → change requested? back through verify-build to this gate
  → pr
```

## Steps

1. **Take the task.** Use the description (plus any Jira key, GitHub issue or pasted brief) passed
   as args. Given only a ticket key or issue number, fetch it first (the Atlassian MCP's `getJiraIssue`, or
   `gh issue view`) so step 2 can route it. If nothing was passed, ask for the task in one line.

2. **Route — feature vs bug.** Something broken or misbehaving → bug path; a feature, change or new
   thing → feature path. Also decide whether there's an **externally-authored** item to reconcile
   (Jira, GitHub issue, AI brief). Ask only if genuinely ambiguous.

   **Readiness scan, once, here:**
   - **Tools:** confirm the path's tools are reachable (the Atlassian MCP, `gh`, browser, MCP). A
     missing one is a blocker to report now, not mid-step.
   - **Working tree + branch:** `git status`. Uncommitted changes would entangle the commits — note
     them so the plan says what to stage. On the default branch, step 5 branches before committing.
   - **Human-only prerequisites:** what the agent can't do — credentials and their scope, external
     access, source cleanup. Hand the list over early so the human can prepare in parallel.

3. **Run the front.** Context files live in `.dev-flow/<task>/`, one directory per task. `<task>` is
   the **ticket key** when there is one (e.g. `PROJ-1234`), else a short kebab-case slug. Fix it once
   here and use it for every sub-step:
   - Feature **with** an external ticket/issue/brief → `/verify-ticket` → `TICKET_CONTEXT.md`. Pass
     any handoff notes or prior research files alongside the ticket.
   - Feature (self-defined, or after verify-ticket) → `/plan-brief` → `PLAN_BRIEF.md`.
   - Bug → `/investigate-bug` → `BUG_CONTEXT.md`.

   **A restart.** If `.dev-flow/<task>/RESTART.md` exists, an earlier run stopped on a wrong
   premise: read it with the task, take its corrected reading as given, and never open `attempt-*/`.

4. **Plan the approach, then get it approved. ⏸** Enter `/plan` mode referencing the context file
   and design the approach **strictly within the task's scope**.

   **First surface the decisive fork(s)** — the one or two choices that most change the build
   (approach, library, in-scope vs deferred) — via AskUserQuestion *before* finalising the plan. Don't
   bury a contested approach as a recommendation the human has to reject. A deferral that would leave
   what's built with no caller — a scope no page reaches, an export nothing imports — isn't a
   deferral: put it as build it whole vs don't build it. **Put decisions to them, and only
   decisions:** anything you could settle by reading code, running a command or checking a tool is a
   fact — go and get it.
   **Then name any conflict, separately from the forks.** A conflict is a constraint the plan
   *can't* satisfy — two requirements that contradict, or one the codebase's conventions make
   impossible within scope. Picking a side silently loses the other where the gate can't see it, so
   state which constraints collide, what the plan does about it, and who owns the call if not the
   person at the gate. Don't dress a conflict up as a fork with a fabricated option. No conflicts →
   say nothing; never invent one.

   **For each numeric limit a criterion sets, measure or work out whether the approach reaches it** at
   the worst case the criterion takes in, not a typical one. One it can't reach is a conflict.

   **Then name what nothing in the flow can check.** A criterion whose layer the brief's Test Tooling
   flags with no tooling, that only a run the repo's CLAUDE.md or README says reaches live data could
   check, or that needs access the agent lacks (a login): list each with the reason. For each, the
   human either provides what's missing — a test login goes in `.dev-flow/<task>/ENVIRONMENT.md`,
   never in CLAUDE.md — or accepts it as a check they'll make by hand.

   **Then say, for each existing function the approach copies or mirrors, whether to share it or
   copy it, and why.** "Do what the existing save does" is where an inline copy starts; a contested
   call is a fork.

   **Then walk the ways this change can go wrong**, in a few lines: state that changes between a
   check and its use (a file edited or gone, a record changed elsewhere), something running at the
   same time (a reload, a second request, a re-entrant call), work still in flight, a resource at its
   limit, and boundary sizes (empty, one, the maximum). Each that applies becomes a numbered
   criterion or a stated non-goal; say nothing of one that doesn't. A failure mode named only in the
   approach gets no test. Then list the guards the approach adds — each refusal, re-check or
   bail-out that stops one — so `/verify-build` can remove each and see whether a test notices.

   **Present the plan summary-first:** a short TL;DR (what changes, why, blast radius), then the
   **acceptance criteria, numbered** — the ticket's as corrected by verify-ticket and by the forks
   decided here, or the plan's own without a ticket — then the detail. Add a **diagram** only when
   the approach branches, loops, fans out across files, or has steps that depend on each other out
   of order — a plain-text one in a fenced block, **never mermaid** (the terminal shows mermaid as
   source). Add a **table of contents** only when the plan has 3+ sections or runs past a screen.

   Then **wait for approval**, revising until approved.

5. **Branch, and persist the approved plan.** On approval, before any code change:
   - **Get on a task branch.** On the default branch, `git switch -c <branch>`, named from `<task>`
     and prefixed by the kind of change: bug path → `fix/` (`hotfix/` when the user calls it one);
     feature path → `feature/`, or `refactor/`, `perf/`, `test/`, `docs/`, `chore/` or `ci/` when the
     plan is only that (e.g. `feature/PROJ-1234-short-slug`). The key in the name is how `/pr` finds
     it. Already on a non-default branch → use it.
   - **Write `.dev-flow/<task>/PLAN.md`** — the approved plan as it was on screen: same scope, same
     length, **no expansion**. Its numbered `## Acceptance criteria` section is the one list every
     later step reads, so write the criteria exactly as approved.

     Record any conflict settled at the gate **under its own `## Accepted conflicts — not criteria`
     heading**, never in the prose, where it would get a test.
     Record each failure mode ruled out at the gate under `## Non-goals — not criteria`, and the
     approach's guards under `## Guards the approach adds`, one line each naming what it stops.
     Record each criterion the human accepted as a hand check under `## Checked by hand`, with what
     to check, and anything they provided in `ENVIRONMENT.md`.

     `.dev-flow/` is git-ignored, so nothing renders this file: keep any diagram plain text. **On
     request**, also write a self-contained `PLAN.html` that draws its own diagram with no CDN.

6. **Author and audit the acceptance tests.** Before any implementation code:
   - `/author-acceptance-tests` — tests from the criteria, independent of the implementation,
     committed. `ACCEPTANCE_TESTS.md` records the `base` commit, the protected test paths, and the
     contracts the build must expose.
   - `/audit-tests` — spawned as a **fresh subagent** (it must not grade tests it just wrote), its
     prompt carrying only `<task>` and `base` → `TEST_AUDIT.md`.

   **⏸ Checkpoint — audit gap.** Pause on what the audit found, not on a blanket "no adequate test".
   Read `checkpoints.md` in this skill's base directory, under *Audit gap*, and act on
   `TEST_AUDIT.md` as it lays out.

7. **Build — survey, then commit as you go.** Reuse what exists before adding anything — props,
   components, renderers, hooks, utilities, conventions — and say in a line why for each new
   abstraction. A reuse call that contradicts the approved plan is a scope breach to raise.

   Build in **logical increments**, **minimally** — the smallest change that satisfies each item, no
   drive-by refactors, extra flags or redundant deriveds. Extracting a helper from code the change
   copies or calls is in scope, not a drive-by. **Stay in scope**: the plan is the
   contract. Satisfy `ACCEPTANCE_TESTS.md`'s tests and contracts, and **never edit** a protected
   test outside an amendment a human approved at step 8 or 9 (any other edit is a tamper breach). An
   existing, unprotected test that the approved plan's behaviour change makes wrong may be updated
   or removed, in the commit that changes the behaviour, with its Decision Log naming the plan item;
   never weaken one just to get green, and never `.skip` one. As each self-contained change is done,
   run the repo's **lint + typecheck** (the commands it declares) and a cheap smoke check (nothing
   the repo's CLAUDE.md or README says reaches live data), then `/commit` it right away. Step 9 runs
   the full matrix.

   **A test that fails only sometimes gets its cause found, not a retry.** Don't rerun it until it
   passes, add a sleep or wait, raise a timeout, or skip it. A flip your change causes is a bug to
   fix; one you can't trace, stop and say so.

   **Implement to the criteria, not to the tests.** The criteria are the bar; the tests only check
   it. Write what holds for every valid input — never hardcode an expected value, special-case a
   fixture, or satisfy a `data-testid` with a stub that carries the selector but not the behaviour.
   Each goes green and passes the tamper check while shipping nothing, so no later gate catches it.
   If a test looks wrong or a criterion is infeasible, **stop and say so**; changing a test is the
   human's call, made as an amendment.

   **Then simplify, once.** After the last build commit, run built-in `/simplify` with `git diff
   <base>` as its target, passed explicitly: its default range includes the acceptance-test commit.
   It leaves its fixes uncommitted. Undo any edit to a protected test and any change that turns a
   check red, run lint, typecheck and the acceptance tests, then `/commit` the rest one logical change
   at a time. An extraction that reverses a reuse call the approved plan made is a scope breach: drop
   it and name it at the REVIEW gate. It's a cleanup, not a check, so step 8 reviews and step 9
   verifies what it leaves.

8. **Review the change — triage, fix, re-review.** Review runs before verification so the verdict
   describes what ships.

   **Round 1 — the whole diff.** Built-in `/code-review` on `git diff <base>`, at an effort
   proportional to the diff (small or mechanical → low–medium; large or risky → high+). **Don't pass
   `--fix`** — it skips the triage.

   **Triage every finding:**
   - **actionable** — a real defect whose fix is inside the approved scope. Fix and `/commit` it.
     Fix the class, not the line: fix other instances of the same defect in `git diff <base>` in that
     commit; instances outside the diff are out-of-scope.
   - **false-positive** — the review misread the code. One line on why, to the REVIEW gate.
   - **out-of-scope** — real, but outside what this change touches or introduces, on a failure mode
     `PLAN.md` lists as a non-goal, or with no
     realistic trigger (name the input that breaks it, or it lands here). Not fixed; one line to the
     REVIEW gate.
   - **needs-decision** — the fix collides with something already agreed. ⏸ below.

   **Round 2+ — the increment, when it's substantial:** `<last-reviewed sha>..HEAD`. Re-review when
   the fixes are a batch (several findings at once, or a set from another reviewer) or one reaches
   files or behaviour beyond what its finding named. A small fix confined to its finding goes
   straight on to verification. A review that returns nothing after a single tool call didn't run:
   report it as **not run**, never clean, and run it again if the increment needed one.

   **Stop when nothing actionable is left.** A consequence of this round's own fixes gets fixed; a
   pre-existing finding only when this change makes it reachable. A round that keeps surfacing
   consequences of its own fixes is thrash — name what's left and take it to the gate. **A finding
   that returns after its fix**, the same defect in whatever form, isn't fixed a third time: take it
   to the checkpoint below.

   **⏸ Checkpoint — a fix that contradicts the bar.** The review is right about the code *and* its
   fix collides with something agreed — usually a protected acceptance test, sometimes a conflict
   accepted at the PLAN gate. Ask via AskUserQuestion, naming the finding and what its fix breaks:
   > - **Take the fix and amend the test** — make both edits as **two commits**: the fix, then the
   >   test change on its own, touching only the protected paths it names. Record
   >   `## Approved test amendment (post-build)` in `ACCEPTANCE_TESTS.md` — the test commit's sha,
   >   paths, approver, and `Changes ONLY:` — with `base` **unchanged**.
   > - **Keep the agreed behaviour** — drop the fix; it rides to the REVIEW gate as a deliberate
   >   decline, with the conflict named.
   > - **Narrow it** — a smaller fix that clears the finding without touching what was agreed.

   **A returning finding** comes here too. First write down the assumption both fixes shared and
   where it came from: the code, the plan, or something from before the flow. Then ask: **Rethink
   the fix** (a different approach, reviewed as an increment), **Start over** when the premise is
   wrong (`checkpoints.md`, *Start over*), or **Take it to the gate** as an open finding.

   **Then built-in `/security-review`, once the loop has settled**, when the change touches a
   security surface: anything that decides who can do what (auth, permissions, secrets, a new
   endpoint), that lets input reach somewhere it can do harm (a query, a shell, `eval` or a
   deserialiser, the DOM, a path or URL), or that changes session, cookie, CORS or crypto config.
   Read both sides of `git diff <base>`, since a removed guard shows only as a `-` line. **Unsure →
   run it.** It reviews `git diff origin/HEAD...`, so first check `git rev-parse --verify
   origin/HEAD`: where that doesn't resolve it reviews nothing — report **not run**, never clean.
   Triage its findings as above.

   **Then, before every `/verify-build` spawn, look for anything nobody approved** in the commits
   since the last such check (the first time, since `base`): a place the build falls short of a
   criterion, or a behaviour change no criterion or plan item asks for. Read each Decision Log's
   Trade-offs and Assumptions, and the diff itself. A trade-off noted in a commit message is not an
   approval. Found one → `checkpoints.md`, *Unapproved changes*; none → go on, saying nothing.

9. **Verify the settled diff.** Spawn `/verify-build` as a **fresh subagent with no build context**,
   at a **strong model regardless of diff size**. Its prompt carries `<task>` and `base` (from
   `ACCEPTANCE_TESTS.md`) — it reads the criteria, tests and audit from disk. Before each pass after
   the first, move the existing `VERIFICATION.md` to `VERIFICATION.attempt-<n>.md`; then, if an
   attempt exists, add `mutated-at: <sha>`, the HEAD in the `base..HEAD` Scope line of the
   highest-numbered one, so the pass mutates only what changed since. Nothing else, on any pass: no
   earlier verdict, finding or attempt number, in any phrasing.
   What a pass needed just to get running — a port, a login, a failure already present at `base`,
   or a fact the human gives you — belongs in `.dev-flow/<task>/ENVIRONMENT.md`; nothing that judges
   a criterion or reports a result at HEAD.

   **⏸ Checkpoint — verify-build failure.** `verified` → the REVIEW gate. `falsified` or
   `couldn't-verify` → read `checkpoints.md` under *Verify-build failure* and ask as it lays out.

   **On an amendment, `base` never moves.** Re-recording it to the amendment commit folds the build
   into the base, so `git diff <base>` no longer contains it and the tamper check and falsification
   both pass on nothing. (Step 6's pre-build strengthen does re-record it — no build exists yet.)

10. **⏸ REVIEW gate — always human, never skipped or auto-approved.** Read `review-gate.md` in
   this skill's base directory and present the gate as it lays out.

   Approval is a plain reply, not a question. **A decision the human must make before the PR** — a
   caller an accepted conflict doesn't name, a follow-up to scope — goes in an AskUserQuestion after
   the gate, one per decision, never as a question inside it.

   **A change asked for at the gate goes back through verification:** commit it, review the
   increment when it's substantial (step 8's round 2+), spawn `/verify-build` as in step 9, and
   present this gate again as `(round <n>)`.

11. **PR.** `/pr`. (CI or bot comments afterwards → `/pr-fix`. A visual walkthrough of the run →
   `/debrief`, opt-in.)

## Guards
- **Three subagents, no more.** `Explore` for recon that would flood the context, `/audit-tests`,
  `/verify-build` — each buys a context the build can't see. No subagent to re-check your own work,
  and no reviewer beyond `/code-review`, step 8's conditional `/security-review` and step 7's
  `/simplify` pass. The sub-tasks those built-ins fan out are theirs to spawn.
- **Opt-in.** The flow runs only when `/dev-flow` is invoked or its steps are run by hand; otherwise
  stay conversational.
- **Scope.** Anything extra you notice → a follow-up at the end.
- **Never push or run `/pr` before the REVIEW gate approves.**
- **Spend the words at the gates.** One line before a long step and one when a checkpoint fires,
  little in between. At each gate, lead with the outcome and rank what you surface — weakest oracle
  over widest reach first.
- **Stop at blockers, fail closed.** A step's tool unavailable, or a subagent unreachable or
  ambiguous → stop and report. A gate the human rejects is revised, not abandoned, unless they say
  stop.
