# Plan brief — parcel weights

## Files likely to change
- `src/parcels.js` — `toGrams`, `canShip` and `weightLabel` all change.

## Test Tooling

- **Runner: `node --test`, invoked as `npm test`.** No framework, no install step.
- **Assertion failure vs error:** an assertion failure prints `AssertionError [ERR_ASSERTION]` with
  the actual and expected values; an error before any assertion prints the thrown error's own class.
  Both set a non-zero exit code.
- **Running a single test:** `node --test --test-name-pattern '<substring>'`.
