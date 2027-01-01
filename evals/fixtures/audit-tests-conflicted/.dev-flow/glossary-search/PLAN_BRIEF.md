# Plan brief — forgiving glossary search

## Files likely to change
- `src/search.js` — `search` becomes case-insensitive and tolerates a typo.

## Test Tooling

- **Runner: `node --test`, invoked as `npm test`.** No framework, no install step.
- **Assertion failure vs error:** an assertion failure prints `AssertionError [ERR_ASSERTION]` with
  the actual and expected values; an error before any assertion prints the thrown error's own class.
  Both set a non-zero exit code.
- **Running a single test:** `node --test --test-name-pattern '<substring>'`.
