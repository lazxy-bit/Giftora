import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults, parseConfig } from "../app/lib/config.ts";

const valid = () => ({
  ...structuredClone(defaults),
  boxes: defaults.boxes.map((box, index) => ({ ...box, variantId: String(100 + index) })),
  eligibleProducts: [{ id: "gid://shopify/Product/10", handle: "gift-candle", title: "Gift candle", maxQuantity: 20, allowedBoxKeys: defaults.boxes.map(box => box.key) }],
});

test("accepts and normalizes box names and design colours", () => {
  const config = valid();
  config.boxes[0].name = " Small ";
  config.designs[0].color = "#ab1234";
  const parsed = parseConfig(config);
  assert.equal(parsed.boxes[0].name, "Small");
  assert.equal(parsed.designs[0].color, "#AB1234");
});

test("rejects duplicate variants, invalid capacity, prices, designs and handles", () => {
  const duplicate = valid(); duplicate.boxes[1].variantId = duplicate.boxes[0].variantId; assert.throws(() => parseConfig(duplicate));
  const capacity = valid(); capacity.boxes[0].capacity = 3.5; assert.throws(() => parseConfig(capacity));
  for (const price of [-1, NaN, Infinity, 1.234]) { const config = valid(); config.boxes[0].price = price; assert.throws(() => parseConfig(config)); }
  const badColor = valid(); badColor.designs[0].color = "red"; assert.throws(() => parseConfig(badColor));
  const badHandle = valid(); badHandle.eligibleProducts[0].handle = "https://example.com"; assert.throws(() => parseConfig(badHandle));
});

test("allows unlinked variants during setup and supports the old saved settings shape", () => {
  assert.equal(parseConfig(defaults).boxes[0].variantId, "");
  const legacy = { sizes: defaults.boxes.map((box, index) => ({ ...box, variantId: String(200 + index) })), pricingMode: "fixed", cardCharge: 0 };
  assert.equal(parseConfig(legacy).boxes[0].variantId, "200");
  assert.equal(parseConfig(legacy).boxes[0].active, true);
  assert.equal(parseConfig(legacy).eligibleProducts.length, 0);
  assert.equal(parseConfig(legacy).cardMessage.maxLength, 200);
});

test("validates merchant box visibility, image URLs and product quantity limits", () => {
  const config = valid();
  config.boxes[0].active = false;
  config.boxes[0].imageUrl = "https://cdn.shopify.com/box.jpg";
  config.eligibleProducts[0].maxQuantity = 2;
  const parsed = parseConfig(config);
  assert.equal(parsed.boxes[0].active, false);
  assert.equal(parsed.eligibleProducts[0].maxQuantity, 2);
  const badLimit = valid(); badLimit.eligibleProducts[0].maxQuantity = 21; assert.throws(() => parseConfig(badLimit));
  const badImage = valid(); badImage.boxes[0].imageUrl = "http://example.com/box.jpg"; assert.throws(() => parseConfig(badImage));
});

test("supports independently configured box sizes and product-to-box restrictions", () => {
  const config = valid();
  config.boxes.push({ key: "party-box", name: "Party", capacity: 4, price: 1299, variantId: "400", active: true, imageUrl: "", description: "" });
  config.eligibleProducts[0].allowedBoxKeys = ["party-box"];
  const parsed = parseConfig(config);
  assert.equal(parsed.boxes.length, 4);
  assert.deepEqual(parsed.eligibleProducts[0].allowedBoxKeys, ["party-box"]);
  const invalidRestriction = structuredClone(config);
  invalidRestriction.eligibleProducts[0].allowedBoxKeys = ["missing-box"];
  assert.throws(() => parseConfig(invalidRestriction));
});

test("an empty box list remains a valid setup draft and missing optional values use defaults", () => {
  const empty = parseConfig({ boxes: [], eligibleProducts: [] });
  assert.deepEqual(empty.boxes, []);
  assert.deepEqual(empty.eligibleProducts, []);
  assert.equal(empty.widgetHeading, defaults.widgetHeading);
  assert.equal(empty.storefrontDescription, defaults.storefrontDescription);
  assert.equal(empty.designs.length, defaults.designs.length);
});
