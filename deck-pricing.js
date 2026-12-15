export function normalizePriceName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeSlug(value) {
  return String(value || "").trim().toLowerCase();
}

export function createPriceIndex(cards) {
  const bySlug = new Map();
  const byName = new Map();
  for (const card of cards || []) {
    if (!card || typeof card !== "object") continue;
    const slug = normalizeSlug(card.slug);
    if (slug) bySlug.set(slug, card);

    const name = normalizePriceName(card.name);
    if (name) {
      const matches = byName.get(name) || [];
      matches.push(card);
      byName.set(name, matches);
    }
  }
  return { bySlug, byName };
}

export function findSnapshotPrice(index, value) {
  const card = value?.card || value || {};
  const slug = normalizeSlug(card.slug);
  if (slug && index.bySlug.has(slug)) return index.bySlug.get(slug);

  for (const name of [card.display_name, card.displayName, card.name]) {
    const normalized = normalizePriceName(name);
    const matches = normalized ? index.byName.get(normalized) : null;
    if (matches?.length === 1) return matches[0];
  }
  return null;
}

export function calculateDeckPriceTotals(entries, collection, priceIndex) {
  const totals = {
    totalCopies: 0,
    missingCopies: 0,
    ownedCopies: 0,
    totalUsd: 0,
    missingUsd: 0,
    ownedUsd: 0,
    totalEur: 0,
    missingEur: 0,
    ownedEur: 0,
    usdPricedCopies: 0,
    usdMissingPricedCopies: 0,
    usdOwnedPricedCopies: 0,
    usdUnpricedCopies: 0,
    usdMissingUnpricedCopies: 0,
    usdOwnedUnpricedCopies: 0,
    eurPricedCopies: 0,
    eurMissingPricedCopies: 0,
    eurOwnedPricedCopies: 0,
    eurUnpricedCopies: 0,
    eurMissingUnpricedCopies: 0,
    eurOwnedUnpricedCopies: 0,
    totalUsdFrom: false,
    missingUsdFrom: false,
    ownedUsdFrom: false,
    totalEurFrom: false,
    missingEurFrom: false,
    ownedEurFrom: false,
  };

  for (const entry of entries || []) {
    const quantity = Math.max(0, Number(entry.quantity) || 0);
    if (!quantity) continue;
    const owned = Math.min(quantity, Math.max(0, Number(collection?.[entry.id]) || 0));
    const missing = quantity - owned;
    totals.totalCopies += quantity;
    totals.missingCopies += missing;
    totals.ownedCopies += owned;

    const price = findSnapshotPrice(priceIndex, entry.card || entry);
    for (const currency of ["usd", "eur"]) {
      const totalKey = currency === "usd" ? "totalUsd" : "totalEur";
      const missingKey = currency === "usd" ? "missingUsd" : "missingEur";
      const value = Number(price?.[currency]);
      const isPriced = price?.[currency] !== null
        && price?.[currency] !== undefined
        && Number.isFinite(value)
        && value >= 0;
      if (!isPriced) {
        totals[`${currency}UnpricedCopies`] += quantity;
        totals[`${currency}MissingUnpricedCopies`] += missing;
        totals[`${currency}OwnedUnpricedCopies`] += owned;
        continue;
      }

      totals[totalKey] += value * quantity;
      totals[missingKey] += value * missing;
      totals[currency === "usd" ? "ownedUsd" : "ownedEur"] += value * owned;
      totals[`${currency}PricedCopies`] += quantity;
      totals[`${currency}MissingPricedCopies`] += missing;
      totals[`${currency}OwnedPricedCopies`] += owned;
      if (price[`${currency}From`] === true) {
        totals[`total${currency === "usd" ? "Usd" : "Eur"}From`] = true;
        if (missing > 0) {
          totals[`missing${currency === "usd" ? "Usd" : "Eur"}From`] = true;
        }
        if (owned > 0) {
          totals[`owned${currency === "usd" ? "Usd" : "Eur"}From`] = true;
        }
      }
    }
  }

  for (const currency of ["usd", "eur"]) {
    const totalKey = currency === "usd" ? "totalUsd" : "totalEur";
    const missingKey = currency === "usd" ? "missingUsd" : "missingEur";
    const ownedKey = currency === "usd" ? "ownedUsd" : "ownedEur";
    if (!totals[`${currency}PricedCopies`] || !totals.totalCopies) {
      totals[totalKey] = null;
    }
    if (!totals.totalCopies) {
      totals[missingKey] = null;
    } else if (totals.missingCopies === 0) {
      totals[missingKey] = 0;
    } else if (!totals[`${currency}MissingPricedCopies`]) {
      totals[missingKey] = null;
    }
    if (!totals.ownedCopies) {
      totals[ownedKey] = 0;
    } else if (!totals[`${currency}OwnedPricedCopies`]) {
      totals[ownedKey] = null;
    }
  }

  return totals;
}
