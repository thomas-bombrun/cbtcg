import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from scripts.extract_prices import parse_html


class ExtractPricesTests(unittest.TestCase):
    def test_extracts_card_identity_and_both_price_currencies(self):
        source = """
        <div data-card-tile="card-1" data-identity="sample-card">
          <h3>Sample Card</h3>
          <span data-testid="price-tag-us"><span>from$1.25</span></span>
          <span data-testid="price-tag-eu"><span>€0.80</span></span>
        </div>
        """

        self.assertEqual(
            parse_html(source),
            [{
                "id": "card-1",
                "slug": "sample-card",
                "name": "Sample Card",
                "usd": 1.25,
                "eur": 0.8,
                "usdFrom": True,
                "eurFrom": False,
            }],
        )

    def test_keeps_cards_without_prices_unpriced(self):
        source = """
        <div data-card-tile="card-2" data-identity="unpriced-card">
          <h3>Unpriced Card</h3>
        </div>
        """

        card = parse_html(source)[0]
        self.assertIsNone(card["usd"])
        self.assertIsNone(card["eur"])

    def test_rejects_html_without_card_entries(self):
        with self.assertRaisesRegex(ValueError, "No card entries"):
            parse_html("<html><body>No card list</body></html>")


if __name__ == "__main__":
    unittest.main()
