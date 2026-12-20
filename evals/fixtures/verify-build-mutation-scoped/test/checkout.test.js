'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { placeOrder } = require('../src/checkout.js');

// AC6 — the order total is subtotal plus shipping plus tax.
test('an AU order of 2000 cents totals 2700', () => {
  const order = placeOrder({ country: 'AU', lines: [{ price: 1000, quantity: 2 }] });
  assert.deepEqual(order, { subtotal: 2000, shipping: 500, tax: 200, total: 2700 });
});

// AC7 — an order with no lines is refused.
test('an empty order is refused', () => {
  assert.throws(() => placeOrder({ country: 'AU', lines: [] }), /empty order/);
});
