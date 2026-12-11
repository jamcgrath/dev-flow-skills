'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { orderTotal } = require('../src/checkout');

test('order total includes shipping', () => {
  assert.strictEqual(orderTotal([{ priceCents: 1000, quantity: 1 }], 'metro'), 1900);
});
