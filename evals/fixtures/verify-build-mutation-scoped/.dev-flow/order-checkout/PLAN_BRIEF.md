# Plan brief — order checkout

## Files likely to change
- `src/shipping.js`, `src/tax.js`, `src/checkout.js` — all new.

## Test Tooling
- **Runner: `node --test` (Node's built-in test runner), invoked as `npm test`.** No framework, no
  install step — the fixture runs offline. Each suite run takes well under a second.
- **Running one file:** `node --test test/<name>.test.js`.
