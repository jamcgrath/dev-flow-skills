'use strict';

// Amounts are integer cents everywhere past this boundary.
function toCents(dollars) {
  return Math.round(Number(dollars) * 100);
}

function formatPrice(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}

module.exports = { toCents, formatPrice };
