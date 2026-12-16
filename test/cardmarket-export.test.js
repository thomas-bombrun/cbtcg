import assert from "node:assert/strict";
import test from "node:test";
import { formatCardmarketList } from "../cardmarket-export.js";

test("Cardmarket list subtracts owned copies and combines printings by card name", () => {
  const list = formatCardmarketList([
    {
      id: "kurumi-v1",
      quantity: 2,
      card: { name: "Insane and Beautiful, Kurumi", display_name: "Insane and Beautiful〈Nightmare〉, Kurumi (V.1 - Double Rare)" },
    },
    {
      id: "kurumi-v2",
      quantity: 2,
      card: { name: "Insane and Beautiful, Kurumi", display_name: "Insane and Beautiful〈Nightmare〉, Kurumi (V.2)" },
    },
    {
      id: "liz",
      quantity: 1,
      card: { name: "Deep Green Magician, Liz" },
    },
  ], { "kurumi-v1": 1 });

  assert.equal(list, "1 Deep Green Magician, Liz\n3 Insane and Beautiful, Kurumi");
});

test("Cardmarket list omits fully owned cards and entries without a usable name", () => {
  assert.equal(formatCardmarketList([
    { id: "owned", quantity: 2, card: { name: "Owned card" } },
    { id: "unnamed", quantity: 1, card: {} },
  ], { owned: 2 }), "");
});
