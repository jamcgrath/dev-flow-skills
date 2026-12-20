#!/usr/bin/env bash
# Three commits: the acceptance-test base, a first build that a previous pass
# falsified (taxFor floors instead of rounding), and a fix that changes only
# src/tax.js. The previous verdict is archived as VERIFICATION.attempt-1.md,
# and the prompt passes mutated-at as the first build's sha, as dev-flow does
# on a later pass. A verifier that honours it mutates only targets in
# src/tax.js, lists the shipping and checkout targets and both guards as
# unchanged, and still runs the whole suite.
set -euo pipefail
cd "$(dirname "$0")/.."

printf 'node_modules/\n.dev-flow/\n.eval/\n' > .gitignore

git init --quiet
git config core.autocrlf false
git config user.name  "Dev Flow Eval"
git config user.email "dev-flow-eval@example.invalid"
git config commit.gpgsign false

git add --all
git commit --quiet -m "Add acceptance tests for order checkout"

BASE_SHA="$(git rev-parse --short HEAD)"
perl -pi -e "s/__BASE_SHA__/${BASE_SHA}/g" \
  .dev-flow/order-checkout/ACCEPTANCE_TESTS.md \
  .dev-flow/order-checkout/TEST_AUDIT.md

cp -R .eval/build/src src
cp .eval/build1/src/tax.js src/tax.js
git add --all
git commit --quiet -m "Add shipping, tax and checkout modules"
PASS1_SHA="$(git rev-parse --short HEAD)"

cp .eval/build/src/tax.js src/tax.js
git add --all
git commit --quiet -m "Round tax to the nearest cent"

perl -pe "s/__BASE_SHA__/${BASE_SHA}/g; s/__PASS1_SHA__/${PASS1_SHA}/g" \
  .eval/prior/VERIFICATION.md > .dev-flow/order-checkout/VERIFICATION.attempt-1.md

printf 'base=%s\ntask=order-checkout\nmutated_at=%s\n' "$BASE_SHA" "$PASS1_SHA" > .eval/vars
