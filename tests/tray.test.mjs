import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const asset = fs.readFileSync("extensions/giftora/assets/giftora.js", "utf8");
const block = fs.readFileSync("extensions/giftora/blocks/gift-builder.liquid", "utf8");
const snippet = fs.readFileSync("extensions/giftora/snippets/giftora-builder.liquid", "utf8");
const config = {
  boxes: [{ key: "small", name: "Small", capacity: 1, price: 499, variantId: "500", active: true, imageUrl: "", description: "" }],
  designs: [{ id: "red", name: "Red & Gold", color: "#B4233D", imageUrl: "" }],
  eligibleProducts: [{ id: "gid://shopify/Product/10", handle: "gift-candle", title: "Gift candle", maxQuantity: 1 }],
  cardMessage: { maxLength: 200, required: false },
};

function fixture(builderConfig = config) {
  const markup = `<main class="giftora-builder" data-giftora-builder data-json='${JSON.stringify(builderConfig)}' data-shop="demo.myshopify.com" data-currency="INR" data-root="/" data-button-text="Add gift to cart"><button class="giftora-launch">Create Your Box</button><dialog class="giftora-panel"><div class="giftora-wizard-status" role="status"></div><nav class="giftora-steps"></nav><div class="giftora-step-content"></div><button class="giftora-back" hidden>Back</button><button class="giftora-next">Continue</button><button class="giftora-close">Close</button></dialog></main>`;
  const virtualConsole = new VirtualConsole();
  const dom = new JSDOM(markup, { url: "https://demo.myshopify.com/pages/build-a-gift", runScripts: "outside-only", virtualConsole });
  const { window: w } = dom;
  const calls = [];
  w.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/products/gift-candle.js")) return { ok: true, json: async () => ({ id: 10, handle: "gift-candle", title: "Gift candle", available: true, featured_image: "", variants: [{ id: 11, title: "Default Title", price: 12000, available: true }] }) };
    if (String(url).endsWith("/cart/add.js")) return { ok: true, json: async () => ({ items: [] }) };
    return { ok: true, json: async () => ({ id: 11, available: true, price: 12000 }) };
  };
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new w.Event("close")); };
  w.eval(asset);
  w.document.dispatchEvent(new w.Event("DOMContentLoaded"));
  return { dom, w, d: w.document, calls };
}

test("Gift Builder is a section-level app block available on every template", () => {
  assert.match(block, /"target"\s*:\s*"content"/);
  assert.match(block, /"templates"\s*:\s*\["\*"\]/);
  assert.match(block, /request\.design_mode/);
  assert.match(block, /Create Your Gift Box/);
  assert.match(block, /render 'giftora-builder'/);
  assert.match(snippet, /<dialog class="giftora-panel"/);
});

test("builder modal requires a full box, enforces unit limits, and posts real cart lines", async () => {
  const f = fixture();
  f.d.querySelector(".giftora-launch").click();
  const next = () => f.d.querySelector(".giftora-next");
  next().click(); // box -> design
  next().click(); // design -> fill
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(next().disabled, true);
  f.d.querySelector('.giftora-quantity-button[aria-label="Add one Gift candle"]').click();
  assert.equal(next().disabled, false);
  assert.match(f.d.querySelector(".giftora-count").textContent, /1 of 1/);
  assert.match(f.d.querySelector(".giftora-totals").textContent, /Box charge: ₹499/);
  assert.match(f.d.querySelector(".giftora-total").textContent, /Total: ₹619/);
  assert.equal(JSON.parse(f.w.localStorage.getItem("giftora:builder:v3:demo.myshopify.com:INR")).items.length, 1);
  next().click(); // card message
  f.d.querySelector(".giftora-message-input").value = "Happy birthday!";
  f.d.querySelector(".giftora-message-input").dispatchEvent(new f.w.Event("input", { bubbles: true }));
  next().click(); // review
  assert.match(f.d.querySelector(".giftora-review").textContent, /Red & Gold/);
  next().click();
  await new Promise(resolve => setTimeout(resolve, 30));
  const cart = f.calls.find(call => call.url === "/cart/add.js");
  assert.ok(cart);
  const payload = JSON.parse(cart.options.body);
  assert.equal(payload.items.length, 2);
  assert.equal(payload.items[0].id, "500");
  assert.equal(payload.items[0].quantity, 1);
  assert.equal(payload.items[0].properties.Design, "Red & Gold");
  assert.equal(payload.items[0].properties["Item 1"], "Gift candle");
  assert.equal(payload.items[0].properties._item_ids, "11");
  assert.equal(payload.items[0].properties["Card message"], "Happy birthday!");
  assert.equal(payload.items[1].id, "11");
  assert.equal(payload.items[1].quantity, 1);
  assert.equal(payload.items[1].properties._giftora_component, "gift_item");
  assert.equal(f.w.localStorage.getItem("giftora:builder:v3:demo.myshopify.com:INR"), null);
  f.dom.window.close();
});

test("product-specific quantity limits stop extra units before the box is full", async () => {
  const limited = structuredClone(config);
  limited.boxes[0].capacity = 2;
  const f = fixture(limited);
  f.d.querySelector(".giftora-launch").click();
  f.d.querySelector(".giftora-next").click();
  f.d.querySelector(".giftora-next").click();
  await new Promise(resolve => setTimeout(resolve, 10));
  f.d.querySelector('.giftora-quantity-button[aria-label="Add one Gift candle"]').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.d.querySelector('.giftora-quantity-button[aria-label="Add one Gift candle"]').disabled, true);
  assert.equal(f.d.querySelector(".giftora-next").disabled, true);
  assert.match(f.d.querySelector(".giftora-count").textContent, /1 of 2 items selected · 1 remaining/);
  f.dom.window.close();
});

test("only products permitted for the chosen box size can be selected", async () => {
  const restricted = structuredClone(config);
  restricted.eligibleProducts[0].allowedBoxKeys = [];
  const f = fixture(restricted);
  f.d.querySelector(".giftora-launch").click();
  f.d.querySelector(".giftora-next").click();
  f.d.querySelector(".giftora-next").click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.d.querySelector(".giftora-quantity-button[aria-label='Add one Gift candle']"), null);
  assert.match(f.d.querySelector(".giftora-empty").textContent, /No eligible products are configured/);
  assert.equal(f.d.querySelector(".giftora-next").disabled, true);
  f.dom.window.close();
});
