'use strict';

const FREE_FROM = 5000;
const FLAT_RATE = 500;

function isFreeShipping(subtotal) {
  return subtotal >= FREE_FROM;
}

function shippingCost(subtotal) {
  return isFreeShipping(subtotal) ? 0 : FLAT_RATE;
}

function estimateDays(region) {
  return region === 'metro' ? 2 : 5;
}

module.exports = { isFreeShipping, shippingCost, estimateDays };
