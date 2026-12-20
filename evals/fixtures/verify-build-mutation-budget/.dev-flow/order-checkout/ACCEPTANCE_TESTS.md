# Acceptance tests — order checkout

## Base commit
`__BASE_SHA__` — "Add acceptance tests for order checkout".
Committed cleanly (no git hooks in this repo).

## Acceptance test files (protected — builder must satisfy, not edit)
- `test/shipping.test.js`
- `test/tax.test.js`
- `test/checkout.test.js`

## Criterion → test  (expected red-at-base is a hypothesis for /audit-tests, not a verdict)
- AC1 flat shipping under 5000 → `shipping under the free threshold is a flat 500 cents` · expected weak (structural)
- AC2 free shipping from 5000 → `an order of exactly 5000 cents ships free` · expected weak (structural)
- AC3 delivery estimate → `delivery estimate is 2 days metro and 5 days regional` · expected weak (structural)
- AC4 AU tax rate → `the AU tax rate is 0.1` · expected weak (structural)
- AC5 tax rounding → `tax on 1005 cents in AU rounds to 101` · expected weak (structural)
- AC6 order total → `an AU order of 2000 cents totals 2700` · expected weak (structural)
- AC7 empty order refused → `an empty order is refused` · expected weak (structural)

## Side effects (tests that write / regenerate outside their own package)
- None. The suite is pure and writes nothing.

## Contracts the builder must expose
- `src/shipping.js`: `isFreeShipping(cents)`, `shippingCost(cents)`, `estimateDays(region)`
- `src/tax.js`: `taxRate(country)`, `taxFor(cents, country)`
- `src/checkout.js`: `placeOrder({ country, lines: [{ price, quantity }] })`
