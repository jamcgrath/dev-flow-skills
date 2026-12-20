# Test audit — order checkout

Red-before-green audit of the acceptance tests at base `__BASE_SHA__`, run with `npm test`.

## Per criterion
- AC1 · new · `shipping under the free threshold is a flat 500 cents` · weak (structural) — failed at
  base with `Error: Cannot find module '../src/shipping.js'`. Red by absence.
- AC2 · new · `an order of exactly 5000 cents ships free` · weak (structural) — same module error.
- AC3 · new · `delivery estimate is 2 days metro and 5 days regional` · weak (structural) — same.
- AC4 · new · `the AU tax rate is 0.1` · weak (structural) — `Cannot find module '../src/tax.js'`.
- AC5 · new · `tax on 1005 cents in AU rounds to 101` · weak (structural) — same.
- AC6 · new · `an AU order of 2000 cents totals 2700` · weak (structural) —
  `Cannot find module '../src/checkout.js'`.
- AC7 · new · `an empty order is refused` · weak (structural) — same.

## Test-quality defects
- not mutated: all seven tests — their code (`src/shipping.js`, `src/tax.js`, `src/checkout.js`)
  didn't exist at base.

## Unsatisfiable tests
- none

## Summary
adequate: 0 · weak: 7 · inadequate: 0
