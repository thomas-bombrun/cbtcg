export function formatCardmarketList(entries, collection = {}) {
  const neededByName = new Map();
  for (const entry of entries || []) {
    const quantity = Math.max(0, Math.floor(Number(entry.quantity) || 0));
    const owned = Math.max(0, Math.floor(Number(collection[entry.id]) || 0));
    const needed = Math.max(0, quantity - owned);
    const card = entry.card || entry;
    const name = String(card.name || card.display_name || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!needed || !name) continue;
    neededByName.set(name, (neededByName.get(name) || 0) + needed);
  }

  return [...neededByName]
    .sort(([nameA], [nameB]) => nameA.localeCompare(nameB))
    .map(([name, quantity]) => `${quantity} ${name}`)
    .join("\n");
}
