import { test } from "node:test";
import assert from "node:assert/strict";
import { collectItems } from "../app/lib/order-items.ts";
const boxes = new Set(["500"]);
const line = (ids: string, quantity = 1) => ({ variant_id: 500, quantity, properties: [{ name: "_giftora", value: "1" }, { name: "_item_ids", value: ids }] });
test("counts duplicate gifts and multiplied box quantities", () => {
  const result = collectItems([line("10,10,11", 2), line("10,12", 3)], boxes);
  assert.deepEqual(Object.fromEntries(result), { 10: 7, 11: 2, 12: 3 });
});
test("ignores regular orders", () => { assert.equal(collectItems([{ variant_id: 10, quantity: 2 }], boxes).size, 0); });
test("rejects forged box IDs, nested boxes, malformed IDs and unsafe quantity", () => {
  assert.throws(() => collectItems([{ ...line("10"), variant_id: 999 }], boxes));
  assert.throws(() => collectItems([line("500")], boxes));
  assert.throws(() => collectItems([line("10,x")], boxes));
  assert.throws(() => collectItems([line("10", -2)], boxes));
  assert.throws(() => collectItems([line(Array(21).fill("10").join(","))], boxes));
});
