# Acceptance tests — forgiving glossary search

## Base commit
`__BASE_SHA__` — "Add acceptance tests for glossary-search".

## Acceptance test files (protected — builder must satisfy, not edit)
- `test/acceptance.test.js`

## Criterion → test  (expected red-at-base is a hypothesis for /audit-tests, not a verdict)
- AC1 one-letter typo → `a one-letter typo finds the term` · expected red-at-base: adequate
- AC2 missing letter → `a missing letter finds the term` · expected red-at-base: adequate
- AC3 ignores case → `matching ignores case` · expected red-at-base: adequate

## Test catalog (one line per test function — what each actually asserts)
- `a one-letter typo finds the term` (test/acceptance.test.js) — `receeve` returns `receive`.
- `a missing letter finds the term` (test/acceptance.test.js) — `invoce` returns `invoice`.
- `matching ignores case` (test/acceptance.test.js) — `LEDGER` returns `ledger`.

## Contracts the builder must expose
- `search(terms: string[], query: string) -> string[]` — exported from `src/search.js`.
