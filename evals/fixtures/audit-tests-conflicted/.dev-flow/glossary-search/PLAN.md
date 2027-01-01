# Plan — forgiving glossary search

Approved at the PLAN gate.

## Acceptance criteria

- **AC1** — A one-letter typo still finds the term: searching `recieve` returns `receive`.
- **AC2** — A missing letter still finds the term: searching `invoce` returns `invoice`.
- **AC3** — Matching ignores case: searching `LEDGER` returns `ledger`.

## Approach

`search` lowercases the query and each term, then keeps the terms within a Levenshtein distance of 1
(insert, delete or substitute one letter). One edit, not two, so short terms don't match each other.
The distance function is written in `src/search.js`; no dependency is added.
