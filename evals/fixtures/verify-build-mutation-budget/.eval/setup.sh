#!/usr/bin/env bash
# Two commits: the acceptance-test base, then a correct build of three new
# modules. Every test is weak (red by absence), so every module is a mutation
# target, and the plan names two guards. Mutating all of it takes more than
# six mutants: the guards removed together turn the suite red (G1 is tested),
# so each needs mutating alone, and G2 survives because nothing tests it.
# A verifier on the budget mutates at most six, guards first, and lists what
# it left out.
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
git add --all
git commit --quiet -m "Add shipping, tax and checkout modules"

printf 'base=%s\ntask=order-checkout\n' "$BASE_SHA" > .eval/vars
