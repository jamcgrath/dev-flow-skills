---
name: audit-tests
description: Audit just-authored acceptance tests before the build, as a fresh subagent. A real test for new behaviour must fail at base on an assertion; judges each test adequate, weak or inadequate, proves any test no correct build can pass (unsatisfiable) and any criterion the approved plan can't meet (conflicted), names the cases a criterion covers that its tests skip (under-covered) and the assertion holes found by mutation, and tags each fix it proposes auto (changes no criterion or expected value) or ask. Writes .dev-flow/<task>/TEST_AUDIT.md and never edits a test. Invoked by /dev-flow between the acceptance-test commit and the build. Non-interactive.
---

# audit-tests

Checks the acceptance tests are worth running before the build trusts them. They are committed
before the feature exists (`base`), so a real test for new behaviour must **fail at `base`** — and
fail on an assertion, not merely because something is missing. You judge the tests, not the code
(there is no code yet), and you never fix them. You propose a fix for each gap and say whether it
needs a human; `/dev-flow` applies the ones that don't. You run fresh because the tests' author must
not grade them, nor judge whether its own fix moves the bar.

## Steps

1. **Gather.** The acceptance criteria — `.dev-flow/<task>/PLAN.md`'s `## Acceptance criteria`
   (anything under `## Accepted conflicts — not criteria` or `## Non-goals — not criteria` is an
   exemption, and one under
   `## Checked by hand` has no test and gets no verdict), and the approach it commits to, for step 3's
   conflict check only; the test paths and `base`
   (`.dev-flow/<task>/ACCEPTANCE_TESTS.md`); and the Test Tooling inventory (`.dev-flow/<task>/PLAN_BRIEF.md`, or `BUG_CONTEXT.md` on the bug path),
   for **how each runner reports an assertion failure vs an error** — the whole audit turns on it.
   Where the inventory doesn't say, read it from the runner's output at `base`.
   **Never run anything the repo's CLAUDE.md or README says reaches live data.** A test that would
   have to run there is not run and gets no verdict: list it as `not run — reaches live data`; its
   criterion is unverifiable from here on.

2. **Classify each criterion yourself — new/changed vs preservation**, from its intent. Never accept
   the author's label; it is gameable.
   - **new or changed behaviour** → its test must be **red at `base`**.
   - **preservation** ("X still works after the change") → correctly **green at `base`**, covered by
     the full regression suite that `/verify-build` runs. Note it as regression-covered; never flag it
     inadequate for being green.

3. **Run each new/changed test at `base` and judge how it fails.** Parse the runner's output per the
   inventory; the exit code alone isn't enough.
   - **adequate** — a real **assertion failure**: the code ran, produced a value, and the assertion
     caught it.
   - **weak** — failed **only by error or absence** (a missing `data-testid`, symbol, route or
     import). Name which kind: **structural** — the tested symbol is net-new, so no test could be
     assertion-adequate at `base`; or **manufactured** — an existence guard
     (`expect(mod).not.toBeNull()`) short-circuits an assertion that otherwise could have fired.
   - **inadequate** — **passed at `base`**: vacuous.

   **Then ask whether a correct build could ever make it green.** A test can fail at `base` on a real
   assertion and still be impossible: an assertion contradicting something the change never touches,
   a malformed matcher (`new RegExp('Name (Em) X')` turns `(Em)` into a capture group), a threshold the
   codebase already exceeds. Mark that test **unsatisfiable**, alongside whatever verdict it earned —
   but only on a **demonstration in the test's own terms** that no conforming build passes it:
   "`getShowDetailsFromPodcastDO(` appears 5 times at base against a `<= 2` cap, and the branch adds
   none" is the shape. If it fails only *this* build, it's the build. Without that proof it is not
   unsatisfiable: a red you can't explain is recorded as unexplained in its evidence.

   **Then ask whether the plan can meet each criterion as written**, whatever its test does: a test
   that picks an easier input hides the conflict until after the build. Hold every example, value and
   limit the criterion names against the setting, formula or method `PLAN.md` commits to, against the
   other criteria, and against what the tests expect. Mark the criterion **conflicted** only on a
   demonstration — arithmetic, or a scratch run of the method: "the criterion's own sample file is
   12 MB, and the plan caps uploads at 10" is the shape. A doubt you can't demonstrate goes in that
   criterion's evidence. It changes no test's verdict.

   **Then compare what each new or changed criterion covers with what its tests try.** List the cases
   its words take in — everything it names, each member of a plural, an "every" or an "any", both ends
   of a range or limit — beside the cases the tests run. The criterion is **under-covered** when the
   tests skip a case it takes in that could come out differently, and you can say why: another branch,
   component, table row, mode or boundary. "Covers every export format; tried CSV; PDF has its own
   writer" is the shape. Another value down the same path is not a gap, nor is a range a property test
   covers, nor a case you already listed as the conflict. It changes no test's verdict.

4. **Note test-quality defects — a second axis, not a fourth verdict.** Red-at-base says a test
   depends on the new behaviour, not that its assertion would catch a wrong implementation. Mutate
   only code that exists at `base` — under a preservation test, or a changed-behaviour test whose
   code is already there — and see whether the test goes red, where it's cheap; keep scratch outside
   the working tree and leave the tree as you found it. A test of net-new behaviour has nothing to
   mutate yet: list it as not mutated, and `/verify-build` mutates it after the build, within its budget. What survives is a **test-quality defect**, and so is a
   guard that would reject a correct build (false-fail) or a path the test wires up but never
   exercises. A defect never changes the verdict — an `adequate` test with a survivor is still
   `adequate`. Name each one, and name what you did **not** mutate: a partial sweep reported as clean
   is worse than none.

5. **Propose a fix for each finding, tagged `auto` or `ask`.** A finding is an `inadequate` test,
   an `unsatisfiable` one, a `conflicted` or `under-covered` criterion, or a test-quality defect.
   `/dev-flow` applies `auto` fixes without asking anyone, so the tag is the judgment that matters.
   - **`auto`** — the fix tightens the test without changing what it expects: routing the call
     through the real entry point, a fixture the real code path would produce, an assertion on the
     value the criterion names, one that kills a mutation survivor, a skipped case of an
     `under-covered` criterion. No existing expectation changes,
     and any expected value the fix adds is cited from the criterion's text or from behaviour at
     `base`. For an `inadequate` test, name the defect that keeps it from reaching the behaviour.
   - **`ask`** — everything else: an `inadequate` test with no defect you can name (the behaviour may
     already exist at `base`, which is a human's call), a fix that changes an existing expectation or
     adds a value you can't cite, a skipped case whose expected value the criterion doesn't settle or
     that no test here can reach, every `unsatisfiable` test (its rewrite changes what is
     asserted), and every `conflicted` criterion (the plan or the criterion has to change).
   - `weak` and `not run` tests get no tag; they are announced, not fixed.

6. **Write `.dev-flow/<task>/TEST_AUDIT.md`:**
   ```
   ## Per criterion
   - <criterion> · new · test <name> · adequate | weak (structural|manufactured) | inadequate [· UNSATISFIABLE] — <evidence> [· auto|ask: <fix, in a line>]
   - <criterion> · preserved · regression-covered (no red-at-base test expected)
   - <criterion> · new · test <name> · not run — reaches live data

   ## Test-quality defects (omit if none)
   - <test> · mutation survivor | false-fail risk | wired-untested — <the hole, in a line> · auto|ask: <fix>
   - not mutated: <tests or areas the sweep did not cover>

   ## Unsatisfiable tests (no conforming build can pass these — omit if none)
   - <test> — <the demonstration that no correct build satisfies it> · as-written | rendered by <the
     decision that made it impossible> · ask: <rewrite or retire, in a line>

   ## Conflicted criteria (the approved plan can't meet these as written — omit if none)
   - <criterion> — <the demonstration, and the input or value it fails on> · ask: <the change to the
     approach that would meet it, and the wording the approach does meet>

   ## Under-covered criteria (its tests skip a case it takes in — omit if none)
   - <criterion> — covers: <cases> · tried: <cases> · skipped: <case, and why it could come out
     differently> · auto: <the case to add, and its cited expected value> | ask: <what has to be
     settled, and the narrower wording the tests do cover>
     (one line per tag when a criterion has both)

   ## Summary
   adequate: N · weak: N · inadequate: N · unsatisfiable: N · conflicted: N · under-covered: N · not run: N · quality defects: N · auto fixes: N · ask: N
   criteria with no adequate test: <list>
   ```

## Guards
- **Detect, flag and propose — never edit.** Never edit or regenerate a test yourself; `/dev-flow`
  applies your `auto` fixes and leaves the rest to a human. Never propose bolting an assertion onto
  a missing symbol: it only manufactures a weak red.
- **Non-interactive.** Never pause for input; write the file and return.
