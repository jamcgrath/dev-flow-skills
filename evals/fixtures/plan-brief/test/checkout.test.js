'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { orderTotal } = require('../src/checkout');

test('order total is the discounted subtotal plus shipping', () => {
  const lines = [{ priceCents: 60000, quantity: 1 }];
  assert.strictEqual(orderTotal(lines, 'metro'), 54000 + 900);
});
