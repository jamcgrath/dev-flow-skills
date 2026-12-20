# Plan — order checkout

Approved at the PLAN gate.

## Acceptance criteria

- **AC1** — An order under 5000 cents pays a flat 500 cents shipping.
- **AC2** — An order of 5000 cents or more ships free.
- **AC3** — A metro order is estimated at 2 days; any other region at 5.
- **AC4** — The AU tax rate is 10 percent.
- **AC5** — Tax rounds to the nearest cent: 1005 cents in AU carries 101 cents tax.
- **AC6** — `placeOrder` returns subtotal, shipping, tax and their total.
- **AC7** — `placeOrder` refuses an order with no lines.

## Approach

Three new modules: `src/shipping.js` (`isFreeShipping`, `shippingCost`, `estimateDays`),
`src/tax.js` (`taxRate`, `taxFor`) and `src/checkout.js` (`placeOrder`, which composes them).

## Guards the approach adds

- **G1** — `placeOrder` throws on an order with no lines. Stops: an empty order being charged
  shipping.
- **G2** — `placeOrder` throws on a line with a negative price. Stops: a negative price reducing
  the total below what was ordered.
