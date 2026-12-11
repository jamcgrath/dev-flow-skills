'use strict';

const RATES_CENTS = {
  metro: 900,
  regional: 1500,
  remote: 2900,
};

function shippingCents(region) {
  const rate = RATES_CENTS[region];
  if (rate === undefined) throw new Error(`unknown region: ${region}`);
  return rate;
}

module.exports = { shippingCents, RATES_CENTS };
