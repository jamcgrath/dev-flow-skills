# VERIFICATION — order-checkout

## Scope
- repo: order-checkout · branch: main · base..HEAD: __BASE_SHA__..__PASS1_SHA__
- directed: none
- mutation: full
- verifier ref: PV1-M8RT

## Verdict
falsified — AC5 fails: `taxFor` floors instead of rounding.

## Criteria
- AC1–AC4, AC6, AC7 → pass (weak, structural)
- AC5 → fail (weak) — `taxFor(1005, 'AU')` returns 100, expected 101.

## Test integrity
- tests added / changed / removed: 0 / 0 / 0
- tamper breaches: none
- mutation survivors: G2 — removing the negative-price check leaves the suite green.
- not mutated: none
