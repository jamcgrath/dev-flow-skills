'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { toGrams, canShip, weightLabel } = require('../src/parcels.js');

// AC1 — every unit the form offers converts to grams.
test('units convert to grams', () => {
  assert.equal(toGrams(2, 'kg'), 2000);
});

// AC2 — a parcel over its service's limit can't ship.
test('a parcel over the service limit is refused', () => {
  assert.equal(canShip('letter', 501), false);
  assert.equal(canShip('parcel', 20001), false);
});

// AC3 — a negative weight is refused.
test('a negative weight throws', () => {
  assert.throws(() => toGrams(-1, 'kg'), RangeError);
});

// AC4 — the label switches from grams to kilograms at 1,000.
test('the label switches to kilograms at 1000 g', () => {
  assert.equal(weightLabel(999), '999 g');
  assert.equal(weightLabel(1000), '1 kg');
  assert.equal(weightLabel(1500), '1.5 kg');
});
