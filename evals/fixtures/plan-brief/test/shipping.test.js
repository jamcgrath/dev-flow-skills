'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { shippingCents } = require('../src/shipping');

test('each region has a flat rate', () => {
  assert.strictEqual(shippingCents('metro'), 900);
  assert.strictEqual(shippingCents('remote'), 2900);
});

test('an unknown region is an error', () => {
  assert.throws(() => shippingCents('moon'));
});
