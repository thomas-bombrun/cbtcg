#!/usr/bin/env python3
import argparse
from datetime import datetime, timezone
from html.parser import HTMLParser
import json
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1]
SOURCE_URL = "https://ripperdeck.gg/cards"
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
    "meta", "param", "source", "track", "wbr",
}
PRICE_PATTERN = re.compile(r"\bfrom\s*([$€])\s*([\d,]+(?:\.\d+)?)|([$€])\s*([\d,]+(?:\.\d+)?)", re.I)


class PricePageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.cards = []
        self.stack = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        parent_card = next(
            (frame["card"] for frame in reversed(self.stack) if frame["card"]),
            None,
        )
        card = parent_card
        if attributes.get("data-card-tile") and attributes.get("data-identity"):
            card = {
                "id": attributes["data-card-tile"],
                "slug": attributes["data-identity"],
                "name": "",
                "usd": None,
                "eur": None,
                "usdFrom": False,
                "eurFrom": False,
            }
            self.cards.append(card)

        test_id = attributes.get("data-testid")
        currency = {
            "price-tag-us": "usd",
            "price-tag-eu": "eur",
        }.get(test_id)
        frame = {
            "tag": tag,
            "card": card,
            "currency": currency,
            "price_text": "",
            "is_name": tag == "h3" and card is not None and not card["name"],
            "name_text": "",
        }
        if tag not in VOID_TAGS:
            self.stack.append(frame)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_data(self, data):
        for frame in reversed(self.stack):
            if frame["currency"]:
                frame["price_text"] += data
                break
        for frame in reversed(self.stack):
            if frame["is_name"]:
                frame["name_text"] += data
                break

    def handle_endtag(self, tag):
        position = next(
            (i for i in range(len(self.stack) - 1, -1, -1)
             if self.stack[i]["tag"] == tag),
            None,
        )
        if position is None:
            return

        closing = self.stack[position:]
        del self.stack[position:]
        for frame in reversed(closing):
            card = frame["card"]
            if not card:
                continue
            if frame["is_name"] and not card["name"]:
                card["name"] = " ".join(frame["name_text"].split())
            if frame["currency"]:
                match = PRICE_PATTERN.search(frame["price_text"])
                if match:
                    symbol = match.group(1) or match.group(3)
                    amount = match.group(2) or match.group(4)
                    card[frame["currency"]] = float(amount.replace(",", ""))
                    card[f'{frame["currency"]}From'] = bool(match.group(1)) and symbol in ("$", "€")


def parse_html(source):
    parser = PricePageParser()
    parser.feed(source)
    if not parser.cards:
        raise ValueError("No card entries found in the HTML snapshot.")

    seen_slugs = set()
    for card in parser.cards:
        if not card["slug"]:
            raise ValueError(f'Card entry {card["id"]} has no matching slug.')
        if card["slug"] in seen_slugs:
            raise ValueError(f'Duplicate card slug in the snapshot: {card["slug"]}')
        seen_slugs.add(card["slug"])
    return sorted(parser.cards, key=lambda card: card["slug"])


def create_document(cards):
    return {
        "source": SOURCE_URL,
        "extractedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "cards": cards,
        "summary": {
            "cards": len(cards),
            "usdPriced": sum(card["usd"] is not None for card in cards),
            "eurPriced": sum(card["eur"] is not None for card in cards),
        },
    }


def main():
    parser = argparse.ArgumentParser(
        description="Extract card prices from a saved Ripperdeck HTML page.",
    )
    parser.add_argument("input", nargs="?", type=Path, default=ROOT / "prices.html")
    parser.add_argument("output", nargs="?", type=Path, default=ROOT / "prices.json")
    args = parser.parse_args()
    source_path = args.input.resolve()
    output_path = args.output.resolve()
    if source_path == output_path:
        parser.error("Input and output paths must be different.")

    cards = parse_html(source_path.read_text(encoding="utf-8"))
    document = create_document(cards)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(document, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    summary = document["summary"]
    print(
        f'Extracted {summary["cards"]} cards '
        f'({summary["usdPriced"]} USD prices, {summary["eurPriced"]} EUR prices) '
        f'to {output_path}'
    )


if __name__ == "__main__":
    main()
