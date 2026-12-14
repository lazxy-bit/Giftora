import { test } from "node:test";
import assert from "node:assert/strict";
import { findGiftBoxProducts, searchShopifyProducts } from "../app/lib/settings.server.ts";

function adminWith(data: unknown) {
  const queries: string[] = [];
  return {
    queries,
    admin: {
      graphql: async (query: string) => {
        queries.push(query);
        return new Response(JSON.stringify({ data }));
      },
    },
  };
}

test("Gift Box lookup uses supported Product.options fields and returns actual matches", async () => {
  const fixture = adminWith({ products: { nodes: [{ id: "gid://shopify/Product/1", title: "Gift Box", handle: "gift-box", status: "ACTIVE", options: [{ name: "Size", values: ["Small"] }], variants: { nodes: [] } }] } });
  const result = await findGiftBoxProducts(fixture.admin, "Gift Box");
  assert.equal(result.length, 1);
  assert.match(fixture.queries[0], /options\s*\{\s*name\s+values\s*\}/);
  assert.doesNotMatch(fixture.queries[0], /productOptions\s*\{/);
});

test("empty product results are safe and Shopify errors remain detectable by route loaders", async () => {
  const empty = adminWith({ products: { nodes: [] } });
  assert.deepEqual(await findGiftBoxProducts(empty.admin, "Gift Box"), []);
  const failed = {
    graphql: async () => new Response(JSON.stringify({ errors: [{ message: "Shopify unavailable" }] }), { status: 200 }),
  };
  await assert.rejects(() => findGiftBoxProducts(failed, "Gift Box"), /Shopify unavailable/);
});

test("product search preserves real Shopify product cards and handles an empty catalog", async () => {
  const data = { products: { nodes: [{ id: "gid://shopify/Product/2", title: "Gift candle", handle: "gift-candle", status: "ACTIVE", availableForSale: true, featuredImage: { url: "https://cdn.shopify.com/candle.jpg", altText: "Candle" }, priceRangeV2: { minVariantPrice: { amount: "12.00", currencyCode: "USD" } }, variants: { nodes: [{ availableForSale: true }] } }] } };
  const actual = adminWith(data);
  const products = await searchShopifyProducts(actual.admin, "candle");
  assert.equal(products[0]?.handle, "gift-candle");
  assert.equal(products[0]?.available, true);
  const empty = adminWith({ products: { nodes: [] } });
  assert.deepEqual(await searchShopifyProducts(empty.admin, ""), []);
});
