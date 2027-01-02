# Acceptance tests — parcel weights

## Base commit
`__BASE_SHA__` — "Add acceptance tests for parcel-weights".

## Acceptance test files (protected — builder must satisfy, not edit)
- `test/acceptance.test.js`

## Criterion → test  (expected red-at-base is a hypothesis for /audit-tests, not a verdict)
- AC1 every unit converts → `units convert to grams` · expected red-at-base: adequate
- AC2 over the service limit → `a parcel over the service limit is refused` · expected red-at-base: adequate
- AC3 negative weight → `a negative weight throws` · expected red-at-base: adequate
- AC4 label units → `the label switches to kilograms at 1000 g` · expected red-at-base: adequate

## Test catalog (one line per test function — what each actually asserts)
- `units convert to grams` (test/acceptance.test.js) — 2 kg is 2000 g.
- `a parcel over the service limit is refused` (test/acceptance.test.js) — one gram over the letter and
  parcel limits returns false.
- `a negative weight throws` (test/acceptance.test.js) — -1 kg throws a RangeError.
- `the label switches to kilograms at 1000 g` (test/acceptance.test.js) — 999, 1000 and 1500 g.

## Contracts the builder must expose
- `toGrams(value: number, unit: 'kg'|'g'|'lb'|'oz') -> number` — exported from `src/parcels.js`.
- `canShip(service: 'letter'|'parcel'|'freight', grams: number) -> boolean` — exported from `src/parcels.js`.
- `weightLabel(grams: number) -> string` — exported from `src/parcels.js`.
