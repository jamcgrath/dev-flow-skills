'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { taxRate, taxFor } = require('../src/tax.js');

// AC4 — the AU tax rate is 10 percent.
test('the AU tax rate is 0.1', () => {
  assert.equal(taxRate('AU'), 0.1);
});

// AC5 — tax rounds to the nearest cent.
test('tax on 1005 cents in AU rounds to 101', () => {
  assert.equal(taxFor(1005, 'AU'), 101);
});
