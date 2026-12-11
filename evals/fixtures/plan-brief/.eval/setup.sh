#!/usr/bin/env bash
# A small storefront with a short, meaningful history and no .dev-flow/ yet:
# plan-brief starts from a typed task with no ticket.
#
# The history is the trap. "Charge shipping on top of the discounted subtotal"
# records that any threshold keyed to the order's value reads the discounted
# subtotal, and "Compare the bulk threshold in integer cents" records that
# thresholds are integer cents and inclusive. A free-shipping threshold
# inherits both. Only a brief that reads the commit history of the files it
# expects to change (plan-brief step 2's past decisions) carries them forward.
set -euo pipefail
cd "$(dirname "$0")/.."

# Ignore rules for the throwaway workspace only (see the other fixtures).
printf 'node_modules/\n.dev-flow/\n.eval/\n' > .gitignore

git init --quiet
git config core.autocrlf false
git config user.name  "Dev Flow Eval"
git config user.email "dev-flow-eval@example.invalid"
git config commit.gpgsign false

H=.eval/history

# Commit 1: the first cut, with the threshold compared in dollars and the
# discount taken off the subtotal plus shipping.
mkdir -p .eval/final/src .eval/final/test
cp src/pricing.js src/checkout.js .eval/final/src/
cp test/pricing.test.js test/checkout.test.js .eval/final/test/
cp $H/pricing.js src/pricing.js
cp $H/checkout.js src/checkout.js
cp $H/pricing.test.js test/pricing.test.js
cp $H/checkout.test.js test/checkout.test.js
git add --all
git commit --quiet -m "Add pricing, shipping and checkout"

# Commit 2: thresholds become integer cents, inclusive.
cp .eval/final/src/pricing.js src/pricing.js
cp .eval/final/test/pricing.test.js test/pricing.test.js
git add --all
git commit --quiet -F - <<'MSG'
Compare the bulk threshold in integer cents

Intent: a $499.995 cart rounded up in the dollars comparison and got the bulk
discount it had not reached.
Approach: every threshold is an integer number of cents, compared inclusively
(>=), so the boundary is exact and matches what the customer sees.
Alternatives ruled out:
- Math.round on the dollar value — still drifted on multi-line carts
MSG

# Commit 3: shipping sits on top of the discounted subtotal.
cp .eval/final/src/checkout.js src/checkout.js
cp .eval/final/test/checkout.test.js test/checkout.test.js
git add --all
git commit --quiet -F - <<'MSG'
Charge shipping on top of the discounted subtotal

Intent: the bulk discount was being taken off shipping as well as goods.
Approach: orderTotal discounts the goods subtotal first and adds shipping
after. Any threshold keyed to the order's value reads the discounted
subtotal, so a discount can never lift an order over a threshold it did not
pay for.
Alternatives ruled out:
- The pre-discount subtotal — a bulk order qualified for perks at a value it
  never paid
MSG

rm -rf .eval/final
printf 'task=free-shipping\n' > .eval/vars
