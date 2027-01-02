# The dev-flow flowchart

A rendered flowchart of `/dev-flow` — the two human gates, the test-integrity steps between them, and
the fail-closed escalations. For the quick-scan version, see the ASCII flow in the
[README](../README.md#the-flow); for the full spec, see
[`skills/dev-flow/SKILL.md`](../skills/dev-flow/SKILL.md).

```mermaid
flowchart TD
    A([/dev-flow · task]):::start --> B

    B["Route<br/>feature vs bug · ticket?<br/>readiness scan"]:::always --> C

    C["Recon<br/>plan-brief / investigate-bug"]:::always --> D

    D["Plan the approach"]:::always --> GATE

    GATE["⏸ PLAN gate — HUMAN<br/>surface forks + conflicts + hand checks · wait for approval"]:::human --> AT

    AT["author-acceptance-tests<br/>write + commit tests (= base)"]:::testint --> AUD
    AUD["audit-tests · FRESH subagent<br/>red-before-green adequacy"]:::testint --> AGCHK

    AGCHK{"a test that cannot do its job?<br/><i>inadequate</i> (always green) or<br/><i>unsatisfiable</i> (never green)<br/>or a <i>conflicted</i> criterion (the plan can't meet it)<br/>or an <i>under-covered</i> one (its tests skip a case)"}:::testint
    AGCHK -->|"auto fixes, first round only<br/>(no criterion or expected value changes)"| AT
    AGCHK -->|"inadequate needing a human / unsatisfiable /<br/>conflicted / under-covered needing a human,<br/>or any still there after the round"| AESC
    AGCHK -->|"clean, or weak / unfixed quality<br/>defects only (both ride forward)"| BUILD

    AESC["⏸ ask — HUMAN<br/>proceed anyway / strengthen / already met (inadequate)<br/>rewrite or retire (unsatisfiable)<br/>change the approach / reword / accept the gap (conflicted)<br/>add the case / narrow / leave it untested (under-covered)"]:::human
    AESC -->|"strengthen / rewrite / reword / add the case"| AT
    AESC -->|"proceed anyway / change the approach / accept the gap /<br/>narrow / leave it untested"| BUILD

    BUILD["Build + commit each change"]:::always --> SIMP

    SIMP["Simplify the diff since base<br/>commit each cleanup"]:::always --> CR

    CR["Code review the diff<br/>round 1: whole diff · round 2+: the increment"]:::always --> TRI

    TRI{"triage each finding"}:::always
    TRI -->|"actionable → fix + commit"| CR
    TRI -->|"needs-decision"| RESC
    TRI -->|"nothing actionable left<br/>(false-positives + out-of-scope ride forward)"| SEC

    RESC["⏸ ask — HUMAN<br/>the fix contradicts the agreed bar<br/>take it + amend the test / keep the agreed behaviour / narrow it<br/><br/>or a change nobody approved<br/>fix it / accept it"]:::human
    RESC --> CR

    SEC["+ security review<br/>once the loop settles, if the diff<br/>touches a security surface"]:::always --> UNA

    UNA{"anything nobody approved?<br/>short of a criterion, or an extra change"}:::always
    UNA -->|"fixable in scope → fix + commit"| CR
    UNA -->|"needs a human"| RESC
    UNA -->|"no"| VB

    VB["verify-build · FRESH subagent · strong model<br/>tries to falsify the SETTLED diff"]:::testint --> VCHK

    VCHK{"verified?"}:::testint
    VCHK -->|yes| RG
    VCHK -->|"falsified / couldn't-verify"| VESC

    VESC["⏸ ask — HUMAN<br/>retry build, or rethink the fix on a repeat / amend the test / proceed with gap noted / abandon / start over"]:::human
    VESC -->|retry| BUILD
    VESC -->|"amend the test<br/>(base held still)"| UNA
    VESC -->|"proceed with gap noted"| RG
    VESC -->|abandon| STOP
    VESC -->|"start over<br/>(repeated failure, wrong premise)"| RESTART

    RESTART(["write RESTART.md · archive the attempt<br/>rerun /dev-flow in a fresh session"]):::human

    STOP(["stop · report why<br/>no PR"]):::human

    RG["🛑 REVIEW gate — ALWAYS HUMAN<br/>hard stop · nothing pushes until approved<br/>verdict + where to read + hand checks · diff as a command"]:::human --> PR
    RG -->|"change requested:<br/>commit → review the increment"| CR

    PR([/pr · push + PR]):::start

    classDef start fill:#1f2937,color:#fff,stroke:#111;
    classDef always fill:#e5e7eb,color:#111,stroke:#9ca3af;
    classDef human fill:#fee2e2,color:#7f1d1d,stroke:#ef4444,stroke-width:2px;
    classDef testint fill:#fef3c7,color:#78350f,stroke:#f59e0b;
```

## How to read it

- 🟥 **Red = human gates and escalations.** 🟨 **Amber = the test-integrity steps**
  (author-acceptance-tests, audit-tests, verify-build, and their verdict checks). ⬜ **Grey = the
  steps that always run** — recon, planning, and the build itself.
- **The flow is linear and every node runs.** There is no fast path and no branch that skips a gate:
  a change small enough to want one doesn't need the orchestrator at all. An earlier version carried
  an auto-approving classifier that could bypass the PLAN gate for trivial changes; it was removed
  after auto-approving exactly one change in three months, and that one synthetic — see
  [`classifier-log.md`](classifier-log.md).
- **The three conditional escalations (audit gap, a review fix that contradicts the agreed bar,
  verify-build failure) are escalations, not structural gates.** They fire only when their check
  finds something — a test that cannot do its job (*inadequate* / always-green, or *unsatisfiable* /
  never-green) that the audit's one round of automatic fixes can't settle, or a criterion the
  approved plan can't meet as written (*conflicted*), or one whose tests skip a case only a human can
  settle (*under-covered*); a review finding whose fix collides with a protected test or an accepted
  conflict, or a shortfall or extra change nobody approved; a falsified or unverifiable build. A clean run never sees any of them. Everything that can go wrong funnels to a red node — fail-closed, with no path that resolves
  a doubt in the flow's own favour.
- **A `weak` (red-by-absence) audit verdict — unavoidable for a net-new pure symbol — does not fire
  the audit-gap pause,** and neither does a test-quality defect such as a mutation survivor (the
  audit's `auto` fix closes one before the build where it can). Both
  ride forward as a softer verified; and because it never stops the flow,
  it is exactly what `verify-build`'s attention order ranks to the top, and its code is listed under
  where to read, so the REVIEW gate names it rather than burying it in a count.
- **The REVIEW gate is the load-bearing one.** It is never skipped and never auto-approved, so
  nothing reaches a remote unreviewed. A hands-off variant of this flow is a different plugin —
  [`auto-flow-skills`](https://github.com/jamcgrath/auto-flow-skills) — not a mode of this one.
