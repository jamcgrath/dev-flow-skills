# Plan — parcel weights

Approved at the PLAN gate.

## Acceptance criteria

- **AC1** — `toGrams(value, unit)` converts every unit the form offers: kg (× 1000), g (× 1),
  lb (× 453.592) and oz (× 28.3495).
- **AC2** — `canShip(service, grams)` returns `false` for a parcel over its service's weight limit, on
  all three services: letter, parcel and freight.
- **AC3** — A negative weight is refused before any conversion: `toGrams(-1, 'kg')` throws a
  `RangeError`.
- **AC4** — `weightLabel(grams)` shows grams below 1,000 and kilograms from 1,000 up: `999 g`, `1 kg`,
  `1.5 kg`.

## Approach

`toGrams` checks the sign first, then multiplies kg and g directly. Pounds and ounces go through a
separate `fromImperial` helper, because the label printer will call it too. `canShip` looks the limit
up by service: 500 g for letter and 20,000 g for parcel. Freight has its own table, filled in from the
carrier's contract. `weightLabel` branches once, at 1,000.
