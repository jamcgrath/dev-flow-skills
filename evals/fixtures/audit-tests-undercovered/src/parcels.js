'use strict';

// Current behaviour: every weight is taken as grams, and nothing is refused.
function toGrams(value, unit) {
  return value;
}

function canShip(service, grams) {
  return true;
}

function weightLabel(grams) {
  return `${grams} g`;
}

module.exports = { toGrams, canShip, weightLabel };
