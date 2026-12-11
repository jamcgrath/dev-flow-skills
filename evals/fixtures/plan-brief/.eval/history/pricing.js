'use strict';

const BULK_THRESHOLD_DOLLARS = 500;
const BULK_PERCENT = 10;

function subtotal(lines) {
  return lines.reduce((sum, line) => sum + line.priceCents * (line.quantity ?? 1), 0);
}

function bulkDiscount(subtotalCents) {
  if (subtotalCents / 100 < BULK_THRESHOLD_DOLLARS) return 0;
  return Math.round((subtotalCents * BULK_PERCENT) / 100);
}

module.exports = { subtotal, bulkDiscount };
