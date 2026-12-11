export type OrderLine = { variant_id: number | string | null; quantity: number; properties?: { name: string; value: unknown }[] };
export function collectItems(lines: OrderLine[], allowedBoxes: Set<string>) {
  const quantities = new Map<string, number>();
  for (const line of lines) {
    const properties = Object.fromEntries((line.properties || []).map(p => [p.name, p.value]));
    if (properties._giftora !== "1" || !properties._item_ids) continue;
    if (!allowedBoxes.has(String(line.variant_id))) throw new Error("Unrecognized Giftora box variant.");
    const ids = String(properties._item_ids).split(",");
    if (!ids.length || ids.length > 20 || ids.some(id => !/^[1-9]\d{0,19}$/.test(id))) throw new Error("Invalid gift component IDs.");
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000) throw new Error("Invalid box quantity.");
    for (const id of ids) {
      if (allowedBoxes.has(id)) throw new Error("Gift boxes cannot contain other gift boxes.");
      quantities.set(id, (quantities.get(id) || 0) + line.quantity);
    }
  }
  return quantities;
}
