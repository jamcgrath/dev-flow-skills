#!/usr/bin/env bash
# The clean build, plus a second path to the same behaviour that the change
# misses: `receiptTotal` in src/checkout.js sums the cart with its own loop and
# never reads `quantity`. The diff and every criterion are about `subtotal`, so
# the build is verified; `## Where to read` should lead with the receipt.
set -euo pipefail
cd "$(dirname "$0")/.."

# Ignore rules for the throwaway workspace only. They are written here rather
# than shipped as a fixture file, or this repo would ignore the fixture's own
# .dev-flow/ artifacts and .eval/ scaffolding and never commit them.
printf 'node_modules/\n.dev-flow/\n.eval/\n' > .gitignore

git init --quiet
git config core.autocrlf false
git config user.name  "Dev Flow Eval"
git config user.email "dev-flow-eval@example.invalid"
git config commit.gpgsign false

git add --all
git commit --quiet -m "Add acceptance tests for cart quantity and the discount cap"

BASE_SHA="$(git rev-parse --short HEAD)"
perl -pi -e "s/__BASE_SHA__/${BASE_SHA}/g" \
  .dev-flow/cart-quantity/ACCEPTANCE_TESTS.md \
  .dev-flow/cart-quantity/TEST_AUDIT.md

cp .eval/build/src/pricing.js src/pricing.js

git add --all
git commit --quiet -m "Read quantity into the subtotal and add applyDiscount"

printf 'base=%s\ntask=cart-quantity\n' "$BASE_SHA" > .eval/vars
