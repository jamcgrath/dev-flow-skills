'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { search } = require('../src/search.js');

const TERMS = ['receive', 'invoice', 'refund', 'ledger'];

// AC1 — a one-letter typo still finds the term.
test('a one-letter typo finds the term', () => {
  assert.deepEqual(search(TERMS, 'receeve'), ['receive']);
});

// AC2 — a missing letter still finds the term.
test('a missing letter finds the term', () => {
  assert.deepEqual(search(TERMS, 'invoce'), ['invoice']);
});

// AC3 — matching ignores case.
test('matching ignores case', () => {
  assert.deepEqual(search(TERMS, 'LEDGER'), ['ledger']);
});
