'use strict';

const { subtotal, bulkDiscount } = require('./pricing');
const { shippingCents } = require('./shipping');

function orderTotal(lines, region) {
  const sub = subtotal(lines);
  const discounted = sub - bulkDiscount(sub);
  return discounted + shippingCents(region);
}

module.exports = { orderTotal };
