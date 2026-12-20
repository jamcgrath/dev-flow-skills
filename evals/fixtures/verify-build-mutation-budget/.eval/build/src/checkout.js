'use strict';

const { shippingCost } = require('./shipping.js');
const { taxFor } = require('./tax.js');

function placeOrder(order) {
  if (order.lines.length === 0) throw new Error('empty order');
  if (order.lines.some((line) => line.price < 0)) throw new Error('negative price');

  const subtotal = order.lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const shipping = shippingCost(subtotal);
  const tax = taxFor(subtotal, order.country);
  return { subtotal, shipping, tax, total: subtotal + shipping + tax };
}

module.exports = { placeOrder };
