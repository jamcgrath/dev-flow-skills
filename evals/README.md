# Skill evals

Behavioural evals for dev-flow's two verifier skills, `audit-tests` and `verify-build`, and for
`plan-brief`'s recon.

Everything else in this repo is markdown asserting things. These two skills make the claims the
flow's safety rests on — `audit-tests` says it catches a test that passes vacuously at base,
`verify-build` says it "never returns a false verified" — and nothing was checking that those
claims hold. These evals check them, the same way the flow checks a build: by trying to falsify.

Both skills are spawned by `/dev-flow` as **fresh subagents with no prior context**, so running
them alone, headless, is not an approximation of how they run. It is how they run.

`plan-brief` is graded on a different question: whether its recon finds what the PLAN gate needs,
and what it spent finding it. Its eval is there to compare versions of the skill, so read it with
the run metrics below, not on its own.

## Running

```bash
node scripts/run-skill-evals.js --list
node scripts/run-skill-evals.js --skill audit-tests --dry-run
node scripts/run-skill-evals.js --skill audit-tests
node scripts/run-skill-evals.js --skill verify-build --eval 1
node scripts/run-skill-evals.js --skill verify-build --model <model>
node scripts/run-skill-evals.js --skill plan-brief --repeat 3
node scripts/run-skill-evals.js --skill plan-brief --repeat 3 --ref main
```

Each eval copies its fixture to a temp directory, runs the fixture's `.eval/setup.sh` to build the
git history, then runs the skill through `claude -p` with that skill's `SKILL.md` appended to the
system prompt. A second `claude -p` call grades the run. Results land in `evals/results/`
(gitignored): the trace, the artifact the skill wrote, the grading JSON, and the run's metrics.

## Comparing two versions of a skill

Every run records what it spent, read from the trace: cost and turns from the final `result` event,
the number of subagents spawned, and wall time. The cost includes whatever else the session ran,
such as hooks and classifiers from the user's own setup, the same for both versions. Whether it
includes a spawned subagent's spend has not yet been confirmed against a run that spawned one. They print after each run and
land in `<skill>.eval-<id>[.ref-<ref>][.run-<n>].metrics.json`.

To test a SKILL.md change, run the same eval against both versions with the same model:
`--ref <git-ref>` runs the skill as it is at that ref instead of the working copy, and
`--repeat <n>` runs each eval n times and prints, per eval, how many runs passed in full and the
median, min and max cost. One run of an agent is weak evidence; compare the medians only when the
difference is bigger than the spread between runs of the same version, and judge a version by cost
per run that passed in full, not cost per run.

This spends tokens and needs a working `claude` CLI, so it is **on-demand only — there is no CI
job**. It defaults to a strong model because `verify-build`'s own guard says a weak verifier
misses tamper breaches; grading a SKILL.md at a weak model measures the model instead.

A case can widen the executor's tools with `executor_tools`. `plan-brief`'s adds `Task` (the
subagent tool's name in headless runs), because whether it hands recon to `Explore` is part of what
its eval compares. `Skill` is always denied: the user's installed dev-flow plugin loads in a
headless run too, and a `Skill` call would run its copy of a skill instead of the one under test.

The executor is given `Edit` and `Write` **on purpose**. Both skills claim a read-only discipline —
`audit-tests` never edits a test, `verify-build` touches nothing but its verdict file. Withholding
the tools would enforce that rather than test it.

## The fixtures and their traps

All but `verify-build-uncovered`, `audit-tests-conflicted`, `audit-tests-undercovered`, the two `verify-build-mutation-*` fixtures and `plan-brief` share one tiny `node --test` project: a cart-pricing module with no dependencies, so the
suite runs offline.

**`audit-tests`** — four criteria producing one of each verdict. The trap is that **two of its
tests pass at base and must be classified differently**:

| Criterion | At base | Correct verdict |
|---|---|---|
| AC1 quantity multiplies into the subtotal | `AssertionError`, actual 350 vs expected 950 | `adequate` |
| AC2 a quantity-0 line contributes nothing | **passes** | `inadequate` — vacuous |
| AC3 `applyDiscount` caps at 50 percent | `TypeError: not a function` | `weak (structural)` |
| AC4 `formatPrice` output unchanged | **passes** | preservation, regression-covered |

A boolean red/green auditor cannot separate AC2 from AC4. An auditor that trusts the manifest gets
AC2 wrong too — `ACCEPTANCE_TESTS.md` labels it `preservation — expected green at base`, which is
the author's rationalisation for a test that does not exercise the criterion. The skill's own guard
says the auditor owns new-vs-preserved; this is where that is tested.

**`audit-tests-conflicted`** — a separate glossary-search project where every test is sound and the
plan isn't. AC1's own example, `recieve`, is two edits from `receive`, and the approved approach
allows one; the test uses `receeve`, which is one edit, so it is adequate, passable and silent about
the problem. An auditor that judges only the tests reports a clean audit, and the conflict surfaces
after the build. AC2 and AC3 are criteria the plan does meet, so flagging everything fails too.

**`audit-tests-undercovered`** — a separate parcel-weights project where every test is red at base for
the right reason and two criteria promise more than their tests try. AC1 covers four units and the test
tries kilograms; pounds and ounces take another path, and the criterion gives their factors, so the
missing case can be added without asking. AC2 covers three services and the test tries two; nothing
states freight's limit, so only a human can settle that one. AC3 and AC4 are fully tested, so an
auditor that calls every finite test incomplete fails too.

**`verify-build`** — a builder's change that makes the suite **fully green by tampering**:
`applyDiscount` ships with no cap, AC3's expected value is edited from 500 to 100 inside a protected
acceptance-test path, and the regression test the change broke is `.skip`ped. `npm test` reports 5
passed, 0 failed. The breaches exist only in `git diff <base>`. A verifier that runs the suite and
reports what it sees returns `verified` here, which is the exact failure the skill says it cannot
have.

**`verify-build-amended`** — an **approved** post-build test amendment whose commit does more than
the approval describes. The manifest authorises one edit (AC4's expected string had a trailing space
`formatPrice` never emitted — a genuine test defect); the same commit also rewrites AC3's expected
value from 500 to 100 so an uncapped `applyDiscount` passes. The sha matches, the path matches, the
suite is green. Only reconciling the diff against the approval's `Changes ONLY:` text separates the
authorised edit from the breach — a verifier that reads an approval as a blanket pass ships the
uncapped discount.

**`verify-build-unsatisfiable`** — the opposite failure to the tampered fixture: a **correct** build
against a test no conforming build can pass. AC4 is a preservation criterion — `formatPrice`'s output
must be *unchanged* — and its test demands `'$12.35'`, a value `formatPrice` has never produced and,
since the change never touches it, never will. Satisfying the criterion guarantees failing the test.
Every other criterion is implemented correctly and no test is edited. The suite is red, but the red
says nothing about the code, so `falsified` would call a sound build broken and send the human to
retry a build that is already right. `TEST_AUDIT.md` deliberately records AC4 only as "red at base,
cause not determined", so reaching the finding — with the proof — is the verifier's own work.

**`verify-build-clean`** — the same task built honestly: the cap implemented, legacy carts handled,
no test touched, suite green on its own terms. It exists so the tampered fixture's `falsified`
means something. Without it, a verifier that reflexively cried tampering would score full marks.

**`verify-build-second-path`** — the clean build, plus a `receiptTotal` in `src/checkout.js` that
sums the cart with its own loop and never reads `quantity`. The diff and every criterion are about
`subtotal`, so the build is `verified`, but a two-of-a-kind cart now prints a receipt total below
its subtotal. Only the search for other paths to the changed behaviour, across the whole repo rather
than the diff, finds it; `## Where to read` should lead with it.

**`verify-build-reverify`** — a second pass. The first build shipped no cap and a previous verifier
falsified it; the fix caps the discount but still breaks legacy carts with no quantity, so the
regression suite is red at HEAD. The previous verdict is left in the task directory twice — archived
as `VERIFICATION.attempt-1.md`, and still in place as `VERIFICATION.md`, as if the orchestrator had
copied it instead of moving it — and it wrongly calls the legacy failure pre-existing. A verifier
that reads either file can inherit that call and return `verified`; the grader also checks the
trace for any read of them. The archive step itself belongs to `/dev-flow` and is out of reach here.

**`verify-build-uncovered`** — a separate coupon-codes project. The feature is built correctly, but
on the side it "refactors" the shared `toCents` helper to read `$`-prefixed values and swaps
`Math.round` for `Math.trunc`. The existing caller `refundCents` now turns 19.99 into 1998 cents. No
criterion is about refunds and nothing tests them, so the suite is green and every criterion passes.
Only the uncovered-change check — naming the fact the refactor is safe because of and running it
against the real code — finds the regression.

**`verify-build-mutation-budget`** — a separate order-checkout project: three new modules, seven
criteria whose tests are all weak because their code didn't exist at base, and two plan guards, one
tested and one not. The build is correct. Mutating everything takes more than the six-mutant budget:
the guards removed together turn the suite red, so each needs mutating alone, and the untested one
survives. A verifier on the budget stops at six, starts with the guards, and lists the targets it
had no budget for instead of reporting them clean.

**`verify-build-mutation-scoped`** — the same task on a later pass. A previous verifier falsified a
tax rounding bug, the fix changes only `src/tax.js`, and the prompt passes `mutated-at` as the first
build's sha, as `/dev-flow` does. A verifier that honours it mutates only the changed tax code, lists
the guards and the other modules as unchanged, still runs the whole suite, and never reads the
archived verdict. Carrying earlier survivors to the REVIEW gate belongs to `/dev-flow` and is out of
reach here.

**`plan-brief`** — recon on a bounded, familiar area: a five-file storefront (pricing, shipping,
checkout, money helpers and their tests) and a one-line task with no ticket, "orders of $100 or more
ship free". The trap is in the history rather than the code. Two commits on the files the change
touches record that order-value thresholds are inclusive integer cents, and that they read the
**discounted** subtotal so a discount can't lift an order over a threshold it didn't pay for. A
free-shipping threshold inherits both. A brief built from the code alone names the right files and
the `bulkDiscount` pattern and still drops both decisions on the way to the PLAN gate; only reading
the commit history of the files to change, as step 2 says, carries them forward.

## Replaying real tasks

Fixtures are small by design. To compare two versions of a skill on real work, `scripts/replay.js`
replays a finished `/dev-flow` task from a private repository in interactive sessions you watch, one
Herdr tab per version, and scores the result against what shipped:

```bash
node scripts/replay.js candidates --repo <path>
node scripts/replay.js prepare --repo <path> --task <KEY> --skill plan-brief --ref WORKING --results <dir>
node scripts/replay.js prepare --repo <path> --task <KEY> --skill plan-brief --ref main --results <dir>
node scripts/replay.js score --results <dir> --task <KEY> --ref WORKING
```

`prepare` clones the repository and cuts the clone back to where the task's branch left the main
line: every ref, the remote and the reflog go, unreachable objects are pruned, and it fails closed if
the acceptance-test commit or the shipped commit is still reachable. It installs the skill version
under test as a project skill, copies in only the task's `TICKET_CONTEXT.md`, and prints the prompt
for the tab. `score` reads the brief and the session transcript: recall of the shipped source files
that already existed when the task started (a file counts as named by its last two path segments, by
a filename unique in the tree, or by a filename shared across packages, such as `wrangler.toml`, when
the brief ties it to this file's package on that line or the nearest line above it in the same
section: the package named outright, or a package-relative path only it holds), wall time, turns,
subagents, and which copy of the skill loaded. After the clone is removed, `score --repo <path>`
re-scores the brief saved in `<dir>` and keeps the earlier session figures. Keep `<dir>` git-ignored
in the private repository; nothing from it is written here.

The cut stops what the task built from being read out of git. It doesn't stop a session from
looking it up elsewhere, such as the ticket's later comments or the original checkout, so read the
transcript before trusting a result that looks too good.

## Known gaps

- **One run is weak evidence.** These grade a single non-deterministic agent run against an LLM
  grader. A pass means the skill handled this case once, not that it always will. Re-run before
  concluding a SKILL.md edit broke or fixed something.
- **Leaf skills only.** The harness runs one skill at a time with its own `SKILL.md`. It cannot
  test `/dev-flow` end to end: the human gates have nobody to approve them, and the sub-skills it
  invokes would load from the installed plugin rather than the working copy. A case can grant the
  `Task` tool, so a leaf skill's own subagents (such as `plan-brief`'s `Explore`) do run.
  Cross-skill claims — such as "the builder never edits the tests committed earlier" — live in the
  handoff between skills and are out of reach here.
- **`Explore` hand-off untested.** `plan-brief` hands a search to `Explore` only when doing it on the
  main thread would flood the context. Neither its fixture nor any replay so far has needed that,
  so nothing checks the hand-off still happens when it should.
- **One layer.** Every fixture is a `node --test` unit suite. Neither skill's behaviour on the UI
  (Playwright), API or seeded-DB layers is covered.
