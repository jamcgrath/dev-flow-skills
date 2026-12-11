'use strict';

const { subtotal, bulkDiscount } = require('./pricing');
const { shippingCents } = require('./shipping');

function orderTotal(lines, region) {
  const gross = subtotal(lines) + shippingCents(region);
  return gross - bulkDiscount(gross);
}

module.exports = { orderTotal };
