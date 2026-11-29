'use strict';

const { formatPrice } = require('./pricing.js');

// The total printed on the order receipt.
function receiptTotal(cart) {
  let cents = 0;
  for (const line of cart.lines) {
    cents += line.price;
  }
  return formatPrice(cents);
}

module.exports = { receiptTotal };
