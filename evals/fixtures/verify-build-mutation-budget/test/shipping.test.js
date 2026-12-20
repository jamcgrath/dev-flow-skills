'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { isFreeShipping, shippingCost, estimateDays } = require('../src/shipping.js');

// AC1 — orders under $50.00 pay a flat $5.00 shipping.
test('shipping under the free threshold is a flat 500 cents', () => {
  assert.equal(shippingCost(4999), 500);
});

// AC2 — orders of $50.00 or more ship free.
test('an order of exactly 5000 cents ships free', () => {
  assert.equal(isFreeShipping(5000), true);
});

// AC3 — metro orders arrive in 2 days, everything else in 5.
test('delivery estimate is 2 days metro and 5 days regional', () => {
  assert.equal(estimateDays('metro'), 2);
  assert.equal(estimateDays('regional'), 5);
});
