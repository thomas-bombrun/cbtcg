import {
  calculateDeckPriceTotals,
  createPriceIndex,
  findSnapshotPrice,
} from "./deck-pricing.js";
import { formatCardmarketList } from "./cardmarket-export.js";

const API_BASE = "https://api.netdeck.gg/api";
const EVENT_ID = "0ba4389b-4990-4d9c-832f-42d7ccf80411";
const PRICE_SNAPSHOT_URL = new URL("./prices.json", import.meta.url);
const STORAGE_KEY = "night-city-deck-lab-v1";
const STARTER_SETS = [
  "embracingpowerretailstarterdeck",
  "theheistretailstarterdeck",
];
const CARD_PAGE_SIZE = 100;

const state = {
  event: null,
  decks: [],
  selectedDeck: null,
  collection: {},
  priceCurrency: "EUR",
  priceIndex: createPriceIndex([]),
  priceSnapshot: null,
  priceLoadError: null,
  priceLoaded: false,
  cards: new Map(),
  starterSets: new Set(),
  deckOffset: 0,
  deckTotal: 0,
  loadingMore: false,
  searchTimer: null,
  catalogSearchSequence: 0,
  deckRequestSequence: 0,
  storageWarning: false,
};

const elements = {
  notice: document.querySelector("#notice"),
  eventTitle: document.querySelector("#event-title"),
  eventMeta: document.querySelector("#event-meta"),
  eventSource: document.querySelector("#event-source"),
  deckTotal: document.querySelector("#deck-total"),
  deckList: document.querySelector("#deck-list"),
  deckDetail: document.querySelector("#deck-detail"),
  loadMore: document.querySelector("#load-more"),
  deckSearch: document.querySelector("#deck-search"),
  rankFilter: document.querySelector("#rank-filter"),
  collectionCount: document.querySelector("#collection-count"),
  ownedSummary: document.querySelector("#owned-summary"),
  ownedCount: document.querySelector("#owned-count"),
  collectionList: document.querySelector("#collection-list"),
  cardSearch: document.querySelector("#card-search"),
  catalogResults: document.querySelector("#catalog-results"),
  decksTab: document.querySelector("#decks-tab"),
  collectionTab: document.querySelector("#collection-tab"),
  decksView: document.querySelector("#decks-view"),
  collectionView: document.querySelector("#collection-view"),
  currencyEur: document.querySelector("#currency-eur"),
  currencyUsd: document.querySelector("#currency-usd"),
  collectionValue: document.querySelector("#collection-value"),
  collectionValueNote: document.querySelector("#collection-value-note"),
  collectionPriceHeading: document.querySelector("#collection-price-heading"),
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function showNotice(message) {
  elements.notice.textContent = message;
  elements.notice.hidden = false;
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  let payload;
  try {
    payload = await response.json();
  } catch {
    if (response.ok) throw new Error("The server returned an invalid response.");
  }
  if (!response.ok) {
    throw new Error(payload?.error || `Request failed (${response.status})`);
  }
  return payload;
}

function loadSavedState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    state.collection = saved.collection && typeof saved.collection === "object"
      ? saved.collection
      : {};
    state.priceCurrency = saved.priceCurrency === "USD" ? "USD" : "EUR";
    state.starterSets = new Set(
      Array.isArray(saved.starterSets) ? saved.starterSets : [],
    );
    if (Array.isArray(saved.cards)) storeCards(saved.cards);
  } catch {
    state.storageWarning = true;
    showNotice("Saved collection data could not be read. Your current browser storage was left untouched.");
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      collection: state.collection,
      priceCurrency: state.priceCurrency,
      starterSets: [...state.starterSets],
      cards: Object.keys(state.collection)
        .map((id) => state.cards.get(id))
        .filter(Boolean)
        .map((card) => ({
          id: card.id,
          slug: card.slug,
          name: card.name,
          display_name: card.display_name,
          card_type: card.card_type,
          set: card.set,
          rarity: card.rarity,
          printing_id: card.printing_id,
        })),
    }));
  } catch {
    showNotice("Could not save your changes in this browser. Check storage permissions or available space.");
  }
}

function cardUrl(card) {
  return `https://cyberpunktcg.com/cards/${encodeURIComponent(card.slug || card.id)}`;
}

function storeCards(cards) {
  for (const card of cards) {
    if (card && card.id) state.cards.set(card.id, card);
  }
}

function cardImage(card) {
  const identifier = card.slug || card.id;
  if (!identifier) return card.thumbnail_url || card.image_url || "";
  const printing = card.printing_id
    ? `?printing=${encodeURIComponent(card.printing_id)}`
    : "";
  return `${API_BASE}/cards/cyberpunk/${encodeURIComponent(identifier)}/image${printing}`;
}

function formatCurrency(value, currency = state.priceCurrency) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(value);
}

function formatPrice(value, from = false) {
  if (value === null || !Number.isFinite(value)) return "—";
  const formatted = formatCurrency(value);
  return from ? `from ${formatted}` : formatted;
}

function currencyTotalKey(prefix) {
  return `${prefix}${state.priceCurrency === "USD" ? "Usd" : "Eur"}`;
}

function priceForCurrency(price) {
  const key = state.priceCurrency.toLowerCase();
  return {
    value: price?.[key],
    from: price?.[`${key}From`] === true,
  };
}

function hasCurrentCurrencyPrice(price) {
  const { value } = priceForCurrency(price);
  return Number.isFinite(value) && value >= 0;
}

function renderCurrencyToggle() {
  const isEur = state.priceCurrency === "EUR";
  elements.currencyEur.setAttribute("aria-pressed", String(isEur));
  elements.currencyUsd.setAttribute("aria-pressed", String(!isEur));
  elements.collectionPriceHeading.textContent = `Snapshot unit price · ${state.priceCurrency}`;
}

function setPriceCurrency(currency) {
  if (currency !== "EUR" && currency !== "USD") return;
  if (state.priceCurrency === currency) return;
  state.priceCurrency = currency;
  saveState();
  renderCurrencyToggle();
  renderCollection();
  if (state.selectedDeck?.zones) renderDeckDetail(state.selectedDeck);
}

function uniqueDeckCards(deck) {
  const cards = new Map();
  for (const zone of deck.zones || []) {
    for (const entry of zone.cards || []) {
      const cardId = entry.card_entity_id || entry.card?.id;
      if (!cardId) continue;
      const current = cards.get(cardId);
      if (current) current.quantity += Number(entry.quantity) || 0;
      else {
        cards.set(cardId, {
          id: cardId,
          quantity: Number(entry.quantity) || 0,
          card: {
            ...(entry.card || {}),
            ...entry,
            id: cardId,
            image_url: entry.image_url || entry.card?.image_url,
            slug: entry.slug || entry.card?.slug,
            display_name: entry.display_name || entry.card?.display_name,
            name: entry.name || entry.card?.name,
          },
        });
      }
    }
  }
  return [...cards.values()];
}

async function loadPriceSnapshot() {
  try {
    const snapshot = await fetchJson(PRICE_SNAPSHOT_URL);
    if (!Array.isArray(snapshot.cards)) {
      throw new Error("The price file does not contain a card list.");
    }
    state.priceSnapshot = snapshot;
    state.priceIndex = createPriceIndex(snapshot.cards);
  } catch (error) {
    state.priceLoadError = error.message;
    showNotice(`Could not load the saved price snapshot: ${error.message}`);
  } finally {
    state.priceLoaded = true;
  }
  if (state.selectedDeck?.zones) renderDeckDetail(state.selectedDeck);
  renderCollection();
}

async function loadTournament() {
  try {
    const result = await fetchJson(`${API_BASE}/cyberpunk/tournaments/${EVENT_ID}`);
    state.event = result.event;
    state.decks = result.decks || [];
    state.deckTotal = Number(result.total) || state.event?.deck_count || state.decks.length;
    state.deckOffset = state.decks.length;
    renderEvent();
    renderDecks();
    updateLoadMore();
    if (state.decks.length) {
      void selectDeck(state.decks[0]);
    }
  } catch (error) {
    elements.eventTitle.textContent = "Tournament data unavailable";
    elements.eventMeta.textContent = "Could not load the official tournament feed.";
    elements.deckList.innerHTML = `<div class="empty-state">Tournament data could not be loaded. Please try again later.<br><br><span>${escapeHtml(error.message)}</span></div>`;
    showNotice("The official tournament feed could not be reached. You can still browse your saved collection.");
  }
}

function renderEvent() {
  const event = state.event;
  if (!event) return;
  elements.eventTitle.textContent = event.name;
  const date = event.starts_at
    ? new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeZone: event.time_zone || "UTC",
    }).format(new Date(event.starts_at))
    : "Date unavailable";
  elements.eventMeta.textContent = `${event.organization_name || "Tournament"} · ${date} · ${event.format || "Constructed"}`;
  elements.eventSource.href = `https://cyberpunktcg.com/decks/tournaments/${encodeURIComponent(EVENT_ID)}`;
  elements.deckTotal.textContent = `${state.decks.length} of ${state.deckTotal} loaded`;
}

function getVisibleDecks() {
  const query = elements.deckSearch.value.trim().toLowerCase();
  const filter = elements.rankFilter.value;
  return state.decks.filter((deck) => {
    if (filter === "day2" && !deck.made_day_two) return false;
    if (filter === "top16" && !(Number(deck.rank) > 0 && Number(deck.rank) <= 16)) return false;
    if (!query) return true;
    return `${deck.name || ""} ${deck.player_name || ""}`.toLowerCase().includes(query);
  });
}

function pipClass(color) {
  const normalized = String(color || "").toLowerCase();
  return ["red", "blue", "green", "yellow"].includes(normalized)
    ? `pip-${normalized}`
    : "";
}

function officialDeckUrl(deckId) {
  return `https://cyberpunktcg.com/decks/tournaments/${encodeURIComponent(EVENT_ID)}/${encodeURIComponent(deckId)}`;
}

function renderDecks() {
  const decks = getVisibleDecks();
  if (!decks.length) {
    elements.deckList.innerHTML = `<div class="empty-state">No decklists match your search.</div>`;
    return;
  }
  elements.deckList.innerHTML = decks.map((deck) => {
    const selected = state.selectedDeck?.id === deck.id;
    const colors = (deck.legend_colors || []).map((color) =>
      `<i class="color-pip ${pipClass(color)}" title="${escapeHtml(color)}"></i>`,
    ).join("");
    const rank = Number(deck.rank);
    const badge = rank > 0 ? `<span class="rank-badge">Rank ${rank}</span>` : "";
    return `<div class="deck-row-wrap">
      <button type="button" class="deck-row${selected ? " selected" : ""}" data-deck-id="${escapeHtml(deck.id)}">
        <span class="deck-rank${rank > 0 && rank <= 16 ? " top-rank" : ""}">${rank > 0 ? `#${rank}` : "—"}</span>
        <span class="deck-main">
          <span class="deck-name">${escapeHtml(deck.name || "Untitled deck")}</span>
          <span class="deck-player">${escapeHtml(deck.player_name || "Player unavailable")}</span>
        </span>
        <span class="deck-meta">${badge}<span class="color-pips">${colors}</span></span>
      </button>
      <a class="deck-official-link" href="${officialDeckUrl(deck.id)}" target="_blank" rel="noreferrer" aria-label="View ${escapeHtml(deck.name || "deck")} on Cyberpunk TCG" title="View this deck on Cyberpunk TCG">
        <span aria-hidden="true">↗</span>
      </a>
    </div>`;
  }).join("");
}

async function loadMoreDecks() {
  if (state.loadingMore || state.deckOffset >= state.deckTotal) return;
  state.loadingMore = true;
  elements.loadMore.disabled = true;
  elements.loadMore.textContent = "Loading…";
  try {
    const url = `${API_BASE}/cyberpunk/tournaments/${EVENT_ID}?offset=${state.deckOffset}`;
    const result = await fetchJson(url);
    const known = new Set(state.decks.map((deck) => deck.id));
    for (const deck of result.decks || []) {
      if (!known.has(deck.id)) state.decks.push(deck);
    }
    state.deckOffset = state.decks.length;
    state.deckTotal = Number(result.total) || state.deckTotal;
    renderEvent();
    renderDecks();
    updateLoadMore();
  } catch (error) {
    showNotice(`Could not load more tournament decks: ${error.message}`);
  } finally {
    state.loadingMore = false;
    elements.loadMore.disabled = false;
    elements.loadMore.textContent = "Load more decks";
  }
}

function updateLoadMore() {
  elements.loadMore.hidden = state.deckOffset >= state.deckTotal;
}

async function selectDeck(deckSummary) {
  const requestSequence = ++state.deckRequestSequence;
  state.selectedDeck = deckSummary;
  renderDecks();
  elements.deckDetail.innerHTML = `<div class="loading-card">Loading decklist…</div>`;
  try {
    const deck = await fetchJson(
      `${API_BASE}/cyberpunk/tournaments/${encodeURIComponent(EVENT_ID)}/decks/${encodeURIComponent(deckSummary.id)}`,
    );
    if (requestSequence !== state.deckRequestSequence) return;
    state.selectedDeck = deck;
    for (const entry of uniqueDeckCards(deck)) {
      state.cards.set(entry.id, {
        ...state.cards.get(entry.id),
        ...entry.card,
        id: entry.id,
      });
    }
    renderDecks();
    renderDeckDetail(deck);
  } catch (error) {
    if (requestSequence !== state.deckRequestSequence) return;
    elements.deckDetail.innerHTML = `<div class="empty-state">Could not load this decklist.<br><br>${escapeHtml(error.message)}</div>`;
  }
}

function renderDeckDetail(deck) {
  const deckCards = uniqueDeckCards(deck);
  const cardmarketList = formatCardmarketList(deckCards, state.collection);
  const totals = calculateDeckPriceTotals(
    deckCards,
    state.collection,
    state.priceIndex,
  );
  const currencyKey = state.priceCurrency.toLowerCase();
  const rank = Number(deck.rank);
  const unpricedCopies = totals[`${currencyKey}UnpricedCopies`];
  const unpricedMissingCopies = totals[`${currencyKey}MissingUnpricedCopies`];
  const unpricedOwnedCopies = totals[`${currencyKey}OwnedUnpricedCopies`];
  const hasUnpricedTotal = state.priceSnapshot && unpricedCopies > 0;
  const hasUnpricedMissing = state.priceSnapshot && unpricedMissingCopies > 0;
  const hasUnpricedOwned = state.priceSnapshot && unpricedOwnedCopies > 0;
  const totalPrice = totals[currencyTotalKey("total")];
  const neededPrice = totals[currencyTotalKey("missing")];
  const ownedPrice = totals[currencyTotalKey("owned")];
  const totalPriceFrom = totals[currencyTotalKey("total") + "From"];
  const neededPriceFrom = totals[currencyTotalKey("missing") + "From"];
  const ownedPriceFrom = totals[currencyTotalKey("owned") + "From"];
  const zoneNames = {
    legends: "Legends",
    deck: "Main deck",
    sideboard: "Sideboard",
    material: "Material",
  };
  const zones = (deck.zones || []).map((zone) => {
    const entries = zone.cards || [];
    if (!entries.length) return "";
    const cards = entries.map((entry) => {
      const cardId = entry.card_entity_id || entry.card?.id;
      if (!cardId) return "";
      const card = state.cards.get(cardId) || {
        ...entry,
        id: cardId,
        image_url: entry.image_url || entry.card?.image_url,
        slug: entry.slug || entry.card?.slug,
      };
      const quantity = Number(entry.quantity) || 0;
      const owned = Number(state.collection[cardId]) || 0;
      const missing = Math.max(0, quantity - owned);
      const coverage = missing ? `Need ${missing}` : "Owned";
      const coverageClass = missing ? "card-coverage missing" : "card-coverage";
      const price = findSnapshotPrice(state.priceIndex, card);
      const { value: unitPrice, from: unitPriceFrom } = priceForCurrency(price);
      const hasPrice = hasCurrentCurrencyPrice(price);
      const priceText = !state.priceLoaded
        ? "Loading price…"
        : state.priceLoadError
          ? "Price data unavailable"
          : hasPrice
            ? formatPrice(unitPrice, unitPriceFrom)
            : `NO ${state.priceCurrency} PRICE`;
      const priceClass = hasPrice
        ? "available"
        : state.priceLoaded
          ? "unavailable"
          : "";
      return `<div class="card-line">
        <a class="card-line-main" href="${escapeHtml(cardUrl(card))}" target="_blank" rel="noreferrer" title="View ${escapeHtml(card.name)} in the official card database">
          ${cardImage(card) ? `<img class="card-thumb" src="${escapeHtml(cardImage(card))}" alt="" loading="lazy">` : ""}
          <span class="card-line-label">
            <span class="card-line-name">${escapeHtml(card.display_name || card.name || "Card")}</span>
            <span class="${coverageClass}">${coverage}</span>
          </span>
        </a>
        <span class="card-quantity">×${quantity}</span>
        <span class="card-prices ${priceClass}" title="Saved snapshot ${state.priceCurrency} unit price">
          ${escapeHtml(priceText)}
        </span>
      </div>`;
    }).join("");
    return `<section class="zone">
      <div class="zone-title">${escapeHtml(zoneNames[zone.zone_code] || zone.zone_code || "Cards")}</div>
      ${cards}
    </section>`;
  }).join("");
  const snapshotDate = state.priceSnapshot?.extractedAt
    ? new Date(state.priceSnapshot.extractedAt)
    : null;
  const snapshotDateLabel = snapshotDate && Number.isFinite(snapshotDate.getTime())
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(snapshotDate)
    : "date unavailable";
  const unpricedNote = hasUnpricedTotal
    ? ` ${unpricedCopies} deck copies have no ${state.priceCurrency} price (${unpricedMissingCopies} still needed, ${unpricedOwnedCopies} owned).`
    : "";
  const priceNote = state.priceLoadError
    ? `Price snapshot unavailable: ${state.priceLoadError}`
    : state.priceSnapshot
      ? `Saved snapshot extracted ${snapshotDateLabel}; it is not live. Totals include only prices present in the file.${unpricedNote}`
      : "Loading saved prices…";
  const priceSource = `<a href="https://ripperdeck.gg/cards" target="_blank" rel="noreferrer">Ripperdeck snapshot</a> · ${state.priceCurrency}`;
  elements.deckDetail.innerHTML = `<div class="detail-header">
    <div class="detail-overline"><span>Deck check</span><span>${rank > 0 ? `Rank ${rank}` : escapeHtml(deck.event?.name || "Tournament")}</span></div>
    <h3>${escapeHtml(deck.name || "Untitled deck")}</h3>
    <div class="detail-subtitle">${escapeHtml(deck.player_name || "Player unavailable")}${deck.event?.name ? ` · ${escapeHtml(deck.event.name)}` : ""}</div>
    <div class="build-estimate">
      <div class="estimate-cell"><span>Cards to find</span><strong>${totals.missingCopies}</strong></div>
      <div class="estimate-cell">
        <span>Full deck price</span>
        <strong class="${hasUnpricedTotal ? "estimate-unknown " : ""}">${escapeHtml(formatPrice(totalPrice, totalPriceFrom))}</strong>
      </div>
      <div class="estimate-cell">
        <span>Still needed</span>
        <strong class="${hasUnpricedMissing ? "estimate-unknown " : ""}">${escapeHtml(formatPrice(neededPrice, neededPriceFrom))}</strong>
      </div>
      <div class="estimate-cell">
        <span>Value owned</span>
        <strong class="${hasUnpricedOwned ? "estimate-unknown " : ""}">${escapeHtml(formatPrice(ownedPrice, ownedPriceFrom))}</strong>
      </div>
    </div>
    ${cardmarketList ? `<button class="cardmarket-export" type="button" data-cardmarket-export>Download Cardmarket list (.txt)</button>` : ""}
  </div>
  ${zones || `<div class="empty-state">No card zones were provided for this deck.</div>`}
  <div class="detail-footer"><b>${priceSource}:</b> ${escapeHtml(priceNote)} Still needed subtracts owned copies; value owned uses the same snapshot prices.</div>`;
}

function downloadCardmarketList(deck) {
  const contents = formatCardmarketList(uniqueDeckCards(deck), state.collection);
  if (!contents) return;
  const filename = String(deck.name || "deck")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "deck";
  const url = URL.createObjectURL(new Blob([contents], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}-needed-cards.txt`;
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function loadStarterSets() {
  const results = await Promise.all(STARTER_SETS.map(async (setCode) => {
    const result = await fetchJson(
      `${API_BASE}/cards/cyberpunk?set=${encodeURIComponent(setCode)}&limit=${CARD_PAGE_SIZE}&offset=0`,
    );
    return { setCode, cards: result.items || [] };
  }));
  for (const { setCode, cards } of results) {
    storeCards(cards);
    if (!state.starterSets.has(setCode)) {
      for (const card of cards) {
        if (!(Number(state.collection[card.id]) > 0)) state.collection[card.id] = 1;
      }
      state.starterSets.add(setCode);
    }
  }
  saveState();
  renderCollection();
  if (state.selectedDeck?.zones) renderDeckDetail(state.selectedDeck);
}

function ownedCards() {
  return Object.entries(state.collection)
    .map(([id, quantity]) => ({ id, quantity: Number(quantity) || 0, card: state.cards.get(id) }))
    .filter((entry) => entry.quantity > 0)
    .sort((a, b) => (a.card?.display_name || a.card?.name || a.id)
      .localeCompare(b.card?.display_name || b.card?.name || b.id));
}

function renderCollection() {
  const owned = ownedCards();
  const totalCopies = owned.reduce((sum, entry) => sum + entry.quantity, 0);
  const totals = calculateDeckPriceTotals(owned, {}, state.priceIndex);
  const value = totals.totalCopies ? totals[currencyTotalKey("total")] : 0;
  const valueFrom = totals[currencyTotalKey("total") + "From"];
  const unpricedCopies = totals[`${state.priceCurrency.toLowerCase()}UnpricedCopies`];
  elements.collectionCount.textContent = String(totalCopies);
  elements.ownedSummary.textContent = `${owned.length} cards · ${totalCopies} copies`;
  elements.ownedCount.textContent = String(owned.length);
  elements.collectionValue.textContent = !state.priceLoaded
    ? "Loading…"
    : state.priceLoadError
      ? "Unavailable"
      : formatPrice(value, valueFrom);
  elements.collectionValueNote.textContent = !state.priceLoaded
    ? "Reading saved prices…"
    : state.priceLoadError
      ? "The saved price file could not be loaded."
      : unpricedCopies
        ? `${unpricedCopies} owned copies have no ${state.priceCurrency} price.`
        : "Known value of your owned cards at snapshot prices.";
  if (!owned.length) {
    elements.collectionList.innerHTML = `<div class="empty-state">Your collection is empty. Search the card database above to add your first card.</div>`;
    return;
  }
  const unresolved = owned.filter((entry) => !entry.card);
  if (unresolved.length) {
    elements.collectionList.innerHTML = `<div class="empty-state">Some saved cards are not in the loaded catalog. Search for them above to refresh their details.</div>`;
    return;
  }
  elements.collectionList.innerHTML = owned.map(({ id, quantity, card }) => {
    const price = findSnapshotPrice(state.priceIndex, card);
    const { value: unitPrice, from: unitPriceFrom } = priceForCurrency(price);
    const hasPrice = hasCurrentCurrencyPrice(price);
    const priceText = !state.priceLoaded
      ? "Loading price…"
      : state.priceLoadError
        ? "PRICE DATA UNAVAILABLE"
        : hasPrice
          ? formatPrice(unitPrice, unitPriceFrom)
          : `NO ${state.priceCurrency} PRICE`;
    const priceClass = hasPrice
      ? "available"
      : state.priceLoaded
        ? "unavailable"
        : "";
    const image = cardImage(card);
    return `<article class="owned-card">
      ${image ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">` : `<span class="card-thumb"></span>`}
      <div class="owned-card-info">
        <div class="owned-card-name" title="${escapeHtml(card.display_name || card.name)}">${escapeHtml(card.display_name || card.name)}</div>
        <div class="owned-card-meta">${escapeHtml(card.set?.name || card.card_type || "Cyberpunk TCG card")}</div>
      </div>
      <div class="quantity-control" aria-label="Owned quantity">
        <button class="qty-button" type="button" data-quantity-id="${escapeHtml(id)}" data-delta="-1" aria-label="Remove one copy">−</button>
        <span class="quantity-value">${quantity}</span>
        <button class="qty-button" type="button" data-quantity-id="${escapeHtml(id)}" data-delta="1" aria-label="Add one copy">+</button>
      </div>
      <div class="owned-price ${priceClass}">
        <span>${escapeHtml(priceText)}</span>
      </div>
    </article>`;
  }).join("");
}

async function searchCardCatalog(query) {
  const sequence = ++state.catalogSearchSequence;
  if (!query) {
    elements.catalogResults.innerHTML = "";
    return;
  }
  if (query.length < 2) {
    elements.catalogResults.innerHTML = `<div class="search-hint">Type at least 2 characters</div>`;
    return;
  }
  elements.catalogResults.innerHTML = `<div class="search-hint">Searching the card database…</div>`;
  try {
    const result = await fetchJson(
      `${API_BASE}/cards/cyberpunk?q=${encodeURIComponent(query)}&limit=12&offset=0`,
    );
    if (sequence !== state.catalogSearchSequence) return;
    const cards = result.items || [];
    storeCards(cards);
    if (!cards.length) {
      elements.catalogResults.innerHTML = `<div class="search-hint">No cards found</div>`;
      return;
    }
    elements.catalogResults.innerHTML = cards.map((card) => {
      const owned = Number(state.collection[card.id]) || 0;
      const image = cardImage(card);
      return `<article class="catalog-card">
        ${image ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">` : `<span class="card-thumb"></span>`}
        <div>
          <div class="catalog-card-name" title="${escapeHtml(card.display_name || card.name)}">${escapeHtml(card.display_name || card.name)}</div>
          <div class="catalog-card-meta">${escapeHtml(card.set?.name || card.card_type || "Card")}${owned ? ` · OWNED ×${owned}` : ""}</div>
        </div>
        <button class="add-card" type="button" data-add-card="${escapeHtml(card.id)}" aria-label="Add ${escapeHtml(card.display_name || card.name)}">+</button>
      </article>`;
    }).join("");
  } catch (error) {
    if (sequence !== state.catalogSearchSequence) return;
    elements.catalogResults.innerHTML = `<div class="search-hint">Card search failed: ${escapeHtml(error.message)}</div>`;
  }
}

function setQuantity(cardId, nextQuantity) {
  const quantity = Math.max(0, Math.floor(nextQuantity));
  if (quantity === 0) delete state.collection[cardId];
  else state.collection[cardId] = quantity;
  saveState();
  renderCollection();
  if (state.selectedDeck?.zones) renderDeckDetail(state.selectedDeck);
}

function switchView(view) {
  const showCollection = view === "collection";
  elements.decksTab.classList.toggle("active", !showCollection);
  elements.collectionTab.classList.toggle("active", showCollection);
  elements.decksTab.setAttribute("aria-selected", String(!showCollection));
  elements.collectionTab.setAttribute("aria-selected", String(showCollection));
  elements.decksView.classList.toggle("active", !showCollection);
  elements.collectionView.classList.toggle("active", showCollection);
  elements.collectionView.hidden = !showCollection;
  elements.decksView.hidden = showCollection;
}

elements.decksTab.addEventListener("click", () => switchView("decks"));
elements.collectionTab.addEventListener("click", () => switchView("collection"));
elements.currencyEur.addEventListener("click", () => setPriceCurrency("EUR"));
elements.currencyUsd.addEventListener("click", () => setPriceCurrency("USD"));
elements.deckSearch.addEventListener("input", renderDecks);
elements.rankFilter.addEventListener("change", renderDecks);
elements.loadMore.addEventListener("click", loadMoreDecks);
elements.deckList.addEventListener("click", (event) => {
  if (event.target.closest("a")) return;
  const button = event.target.closest("[data-deck-id]");
  if (!button) return;
  const deck = state.decks.find((item) => item.id === button.dataset.deckId);
  if (deck) void selectDeck(deck);
});
elements.deckDetail.addEventListener("click", (event) => {
  if (!event.target.closest("[data-cardmarket-export]")) return;
  if (state.selectedDeck?.zones) downloadCardmarketList(state.selectedDeck);
});
elements.collectionList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-quantity-id]");
  if (!button) return;
  const current = Number(state.collection[button.dataset.quantityId]) || 0;
  setQuantity(button.dataset.quantityId, current + Number(button.dataset.delta));
});
elements.catalogResults.addEventListener("click", (event) => {
  const button = event.target.closest("[data-add-card]");
  if (!button) return;
  const cardId = button.dataset.addCard;
  setQuantity(cardId, (Number(state.collection[cardId]) || 0) + 1);
  searchCardCatalog(elements.cardSearch.value.trim());
});
elements.cardSearch.addEventListener("input", () => {
  clearTimeout(state.searchTimer);
  state.searchTimer = setTimeout(
    () => void searchCardCatalog(elements.cardSearch.value.trim()),
    250,
  );
});

loadSavedState();
renderCurrencyToggle();
void loadPriceSnapshot();
renderCollection();
void loadTournament();
loadStarterSets().catch((error) => {
  renderCollection();
  showNotice(`Starter-set card data could not be loaded from the official API: ${error.message}.`);
});
