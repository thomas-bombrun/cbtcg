import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateDeckPriceTotals,
  createPriceIndex,
  findSnapshotPrice,
} from "../deck-pricing.js";

test("deck totals include full quantities and subtract owned copies", () => {
  const prices = createPriceIndex([
    {
      slug: "priced-card",
      name: "Priced Card",
      usd: 2,
      eur: 1,
      usdFrom: true,
    },
  ]);
  const totals = calculateDeckPriceTotals([
    { id: "one", quantity: 3, card: { slug: "priced-card" } },
    { id: "two", quantity: 1, card: { slug: "unpriced-card" } },
  ], { one: 1 }, prices);

  assert.equal(totals.totalCopies, 4);
  assert.equal(totals.missingCopies, 3);
  assert.equal(totals.totalUsd, 6);
  assert.equal(totals.missingUsd, 4);
  assert.equal(totals.totalEur, 3);
  assert.equal(totals.missingEur, 2);
  assert.equal(totals.ownedUsd, 2);
  assert.equal(totals.ownedEur, 1);
  assert.equal(totals.ownedCopies, 1);
  assert.equal(totals.usdUnpricedCopies, 1);
  assert.equal(totals.usdMissingUnpricedCopies, 1);
  assert.equal(totals.totalUsdFrom, true);
  assert.equal(totals.missingUsdFrom, true);
});

test("name matching only accepts unambiguous prices", () => {
  const index = createPriceIndex([
    { slug: "exact-card", name: "Álpha Card", usd: 1, eur: 0.8 },
    { slug: "other-card", name: "Duplicate Name", usd: 2, eur: 1.8 },
    { slug: "another-card", name: "Duplicate Name", usd: 3, eur: 2.8 },
  ]);

  assert.equal(findSnapshotPrice(index, { display_name: "Alpha Card" }).usd, 1);
  assert.equal(findSnapshotPrice(index, { name: "Duplicate Name" }), null);
});

test("currency totals and owned value only use prices available in that currency", () => {
  const index = createPriceIndex([
    { slug: "usd-only", name: "USD Only", usd: 1.5, eur: null },
  ]);
  const totals = calculateDeckPriceTotals([
    { id: "card", quantity: 2, card: { slug: "usd-only" } },
  ], { card: 1 }, index);

  assert.equal(totals.totalUsd, 3);
  assert.equal(totals.missingUsd, 1.5);
  assert.equal(totals.ownedUsd, 1.5);
  assert.equal(totals.totalEur, null);
  assert.equal(totals.missingEur, null);
  assert.equal(totals.ownedEur, null);
  assert.equal(totals.eurUnpricedCopies, 2);
  assert.equal(totals.eurMissingUnpricedCopies, 1);
  assert.equal(totals.eurOwnedUnpricedCopies, 1);
});

test("all-owned deck has zero remaining price even when some cards are unpriced", () => {
  const index = createPriceIndex([]);
  const totals = calculateDeckPriceTotals([
    { id: "unpriced", quantity: 2, card: { name: "Unknown" } },
  ], { unpriced: 2 }, index);

  assert.equal(totals.totalUsd, null);
  assert.equal(totals.totalEur, null);
  assert.equal(totals.missingUsd, 0);
  assert.equal(totals.missingEur, 0);
});

test("empty deck has unknown totals rather than a zero price", () => {
  const totals = calculateDeckPriceTotals([], {}, createPriceIndex([]));

  assert.equal(totals.totalUsd, null);
  assert.equal(totals.missingUsd, null);
  assert.equal(totals.totalEur, null);
  assert.equal(totals.missingEur, null);
});
