'use strict';

const RATES = { AU: 0.1, NZ: 0.15 };

function taxRate(country) {
  if (!(country in RATES)) throw new Error(`no tax rate for ${country}`);
  return RATES[country];
}

function taxFor(subtotal, country) {
  return Math.round(subtotal * taxRate(country));
}

module.exports = { taxRate, taxFor };
