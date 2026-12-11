'use strict';

const BULK_THRESHOLD_CENTS = 50000;
const BULK_PERCENT = 10;

function subtotal(lines) {
  return lines.reduce((sum, line) => sum + line.priceCents * (line.quantity ?? 1), 0);
}

// Orders at or over the threshold get the bulk percentage off.
function bulkDiscount(subtotalCents) {
  if (subtotalCents < BULK_THRESHOLD_CENTS) return 0;
  return Math.round((subtotalCents * BULK_PERCENT) / 100);
}

module.exports = { subtotal, bulkDiscount, BULK_THRESHOLD_CENTS };
