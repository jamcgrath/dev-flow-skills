'use strict';

// Current behaviour: exact, case-sensitive match on the term.
function search(terms, query) {
  return terms.filter((term) => term === query);
}

module.exports = { search };
