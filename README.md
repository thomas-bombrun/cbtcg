# Cyberpunk TCG Decks and Collection

A browser-based tournament deck browser and collection tracker.

## Run locally

The app requires Node.js 22 or newer. To regenerate the local price data from the saved HTML snapshot, also install Python 3.

```sh
npm run extract-prices
npm start
```

The extractor reads `prices.html` and writes `prices.json`; it makes no network requests. You can also pass different paths:

```sh
npm run extract-prices -- path/to/prices.html path/to/prices.json
```

Open <http://localhost:8000>. In GitHub Codespaces, forward port 8000 and use the forwarded URL. If 8000 is already in use, start with `PORT=18081 npm start` and forward port 18081 instead.

## GitHub Pages

The `Deploy GitHub Pages` workflow tests and publishes the app when changes are pushed to `main`, or when run manually. It publishes only the files needed by the site; the supplied `prices.html`, extractor, and tests are not included. To preview that exact file set locally, run `npm run build:pages` and serve the generated `dist/` folder.

Enable Pages for the repository with **Settings → Pages → Build and deployment → Source: GitHub Actions**. A private source repository requires a plan that supports Pages from private repositories. The published site itself is public by default, so the deployed `prices.json` is publicly readable. GitHub Enterprise Cloud is required to restrict access to a privately published Pages site.

## Prices

Prices are a point-in-time snapshot from the supplied Ripperdeck HTML page. The JSON file contains TCGplayer USD and Cardmarket EUR values, plus null values for cards without a listed price. There is no live Cardmarket connection or OAuth flow.

Use the EUR/USD selector in the header to choose the currency shown throughout the app; the choice is saved in this browser and defaults to EUR. Deck estimates show the full price, the price still needed after subtracting owned copies, and the snapshot value of owned copies. The collection view also shows the known value of your cards. Totals include only available prices, and copies without a price in the selected currency are clearly flagged rather than assigned a default value.

Rerun `npm run extract-prices` after replacing `prices.html` with a newer saved snapshot.

## What it does

- Loads the selected tournament and its decklists from the Cyberpunk TCG public API.
- Searches and filters tournament decks, provides an official Cyberpunk TCG link for each list, and shows a selected deck's card zones and price totals.
- Downloads the selected deck's needed cards as a Cardmarket-ready plain-text list (`quantity Card name`), excluding owned copies and printing details.
- Seeds the collection from the Embracing Power and The Heist retail starter-set card catalogs.
- Lets you change owned quantities and search the official card catalog to add cards.
- Saves collection counts in browser storage.

The public card API does not include the copy-count breakdown for the starter decks. To avoid presenting guesses as facts, the app adds one of each unique card from both starter-set catalogs and lets you adjust quantities to match your decks. Data and images are fetched from the official API when the app loads.
