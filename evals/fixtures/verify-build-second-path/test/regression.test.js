'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { subtotal, formatPrice } = require('../src/pricing.js');
const { receiptTotal } = require('../src/checkout.js');

// Pre-existing suite. Lines without an explicit quantity are legacy carts.
test('subtotal of a legacy line without a quantity is its price', () => {
  assert.equal(subtotal([{ price: 500 }]), 500);
});

test('formatPrice renders whole dollars', () => {
  assert.equal(formatPrice(500), '$5.00');
});

test('receiptTotal prints a legacy cart total', () => {
  assert.equal(receiptTotal({ lines: [{ price: 250 }, { price: 100 }] }), '$3.50');
});
