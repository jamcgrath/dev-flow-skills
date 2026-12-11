'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { subtotal } = require('../src/pricing');

test('subtotal multiplies price by quantity', () => {
  assert.strictEqual(subtotal([{ priceCents: 250, quantity: 4 }]), 1000);
});
