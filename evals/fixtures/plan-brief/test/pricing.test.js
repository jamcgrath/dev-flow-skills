'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { subtotal, bulkDiscount } = require('../src/pricing');

test('subtotal multiplies price by quantity', () => {
  assert.strictEqual(subtotal([{ priceCents: 250, quantity: 4 }]), 1000);
});

test('bulk discount starts at the threshold, inclusive', () => {
  assert.strictEqual(bulkDiscount(49999), 0);
  assert.strictEqual(bulkDiscount(50000), 5000);
});
