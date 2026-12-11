(() => {
  "use strict";
  const $ = (root, selector) => root.querySelector(selector);
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const safeImage = value => {
    try { const url = new URL(value, location.origin); return url.protocol === "https:" ? url.href : ""; }
    catch { return ""; }
  };
  const numericId = value => /^[1-9]\d{0,19}$/.test(String(value));
  const money = (amount, currency) => new Intl.NumberFormat(document.documentElement.lang || "en", { style: "currency", currency }).format(amount);

  async function init(root) {
    if (root.dataset.ready === "true") return;
    root.dataset.ready = "true";
    let config;
    try { config = JSON.parse(root.dataset.json || "null"); } catch { config = null; }
    if (!config || !Array.isArray(config.boxes) || !Array.isArray(config.designs) || !Array.isArray(config.eligibleProducts)) return;
    const boxes = config.boxes;
    const designs = config.designs;
    const products = config.eligibleProducts;
    const currency = root.dataset.currency || "INR";
    const base = root.dataset.root || "/";
    const storageKey = `giftora:builder:v1:${root.dataset.shop}:${currency}`;
    const empty = { step: 0, box: boxes[0]?.key || "", design: designs[0]?.id || "", items: [], recipient: "", message: "", variants: {} };
    let state = empty;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved && typeof saved === "object") {
        state = {
          ...empty,
          ...saved,
          step: Number.isInteger(saved.step) ? Math.max(0, Math.min(4, saved.step)) : 0,
          box: boxes.some(box => box.key === saved.box) ? saved.box : empty.box,
          design: designs.some(design => design.id === saved.design) ? saved.design : empty.design,
          items: Array.isArray(saved.items) ? saved.items.filter(item => item && numericId(item.variantId) && typeof item.title === "string").slice(0, 20) : [],
          recipient: String(saved.recipient || "").slice(0, 100),
          message: String(saved.message || "").slice(0, config.cardMessage.maxLength),
          variants: saved.variants && typeof saved.variants === "object" ? saved.variants : {},
        };
      }
    } catch { /* start with a fresh box if saved data is malformed */ }
    const currentBox = () => boxes.find(box => box.key === state.box) || boxes[0];
    const status = $(root, ".giftora-wizard-status");
    const content = $(root, ".giftora-step-content");
    const back = $(root, ".giftora-back");
    const next = $(root, ".giftora-next");
    const steps = ["Choose box", "Choose design", "Fill the box", "Card message", "Review"];
    let loadingProducts = false;
    let checkoutBusy = false;

    function save() {
      try { localStorage.setItem(storageKey, JSON.stringify(state)); }
      catch { status.textContent = "Your browser could not save progress. Keep this page open while building your gift."; }
    }
    function announce(message) { status.textContent = message; }
    function addImage(container, url, alt, className) {
      const src = safeImage(url);
      if (!src) return;
      const img = element("img", className);
      img.src = src;
      img.alt = alt;
      img.loading = "lazy";
      container.append(img);
    }
    function chosenDesign() { return designs.find(design => design.id === state.design) || designs[0]; }
    function canContinue() {
      if (state.step === 0) return Boolean(currentBox()?.variantId && numericId(currentBox().variantId));
      if (state.step === 1) return Boolean(chosenDesign());
      if (state.step === 2) return state.items.length === currentBox().capacity;
      if (state.step === 3) return !config.cardMessage.required || Boolean(state.message.trim());
      return true;
    }
    function updateControls() {
      back.hidden = state.step === 0;
      next.textContent = state.step === 4 ? (root.dataset.buttonText || "Add gift to cart") : state.step === 3 ? "Review your gift" : "Continue";
      next.disabled = checkoutBusy || (state.step < 4 && !canContinue());
      next.setAttribute("aria-label", state.step === 4 ? (root.dataset.buttonText || "Add gift to cart") : `Continue to ${steps[state.step + 1] || "cart"}`);
    }
    function renderProgress() {
      const nav = $(root, ".giftora-steps");
      nav.replaceChildren();
      steps.forEach((name, index) => {
        const marker = element("span", index === state.step ? "is-current" : index < state.step ? "is-complete" : "", `${index + 1}. ${name}`);
        marker.setAttribute("aria-current", index === state.step ? "step" : "false");
        nav.append(marker);
      });
    }
    function render() {
      content.replaceChildren();
      const title = element("h3", "giftora-step-title", steps[state.step]);
      content.append(title);
      if (state.step === 0) renderBoxes();
      if (state.step === 1) renderDesigns();
      if (state.step === 2) renderProducts();
      if (state.step === 3) renderMessage();
      if (state.step === 4) renderReview();
      renderProgress();
      updateControls();
    }
    function renderBoxes() {
      const grid = element("div", "giftora-choice-grid");
      boxes.forEach(box => {
        const card = element("button", `giftora-choice ${box.key === state.box ? "is-selected" : ""}`);
        card.type = "button";
        card.setAttribute("aria-pressed", String(box.key === state.box));
        const name = element("strong", "", box.name);
        const details = element("span", "", `${box.capacity} items`);
        const price = element("span", "giftora-price", money(Number(box.price), currency));
        card.append(name, details, price);
        card.addEventListener("click", () => {
          if (state.items.length > box.capacity) {
            announce(`Remove ${state.items.length - box.capacity} item(s) before choosing this smaller box.`);
            return;
          }
          state.box = box.key;
          save(); render();
        });
        grid.append(card);
      });
      content.append(grid);
    }
    function renderDesigns() {
      const preview = element("div", "giftora-box-preview");
      preview.setAttribute("aria-label", `Box colour preview: ${chosenDesign().name}`);
      preview.style.setProperty("--giftora-box-color", chosenDesign().color);
      if (chosenDesign().imageUrl) addImage(preview, chosenDesign().imageUrl, "", "giftora-design-image");
      content.append(preview);
      const grid = element("div", "giftora-design-grid");
      designs.forEach(design => {
        const card = element("button", `giftora-design ${design.id === state.design ? "is-selected" : ""}`);
        card.type = "button";
        card.setAttribute("aria-pressed", String(design.id === state.design));
        const swatch = element("span", "giftora-swatch");
        swatch.style.backgroundColor = design.color;
        swatch.setAttribute("aria-hidden", "true");
        card.append(swatch, element("span", "", design.name));
        card.addEventListener("click", () => { state.design = design.id; save(); render(); });
        grid.append(card);
      });
      content.append(grid);
    }
    async function loadProducts() {
      if (loadingProducts || root._giftoraProducts) return root._giftoraProducts || [];
      loadingProducts = true;
      announce("Loading eligible gifts…");
      try {
        root._giftoraProducts = await Promise.all(products.map(async product => {
          const response = await fetch(`${base}products/${encodeURIComponent(product.handle)}.js`, { credentials: "same-origin" });
          if (!response.ok) throw new Error(`Could not load ${product.title}.`);
          return response.json();
        }));
        return root._giftoraProducts;
      } catch (error) {
        announce(error.message || "Could not load eligible products. Refresh and try again.");
        return [];
      } finally { loadingProducts = false; }
    }
    function renderProducts() {
      const box = currentBox();
      const count = element("p", "giftora-count", `${state.items.length} of ${box.capacity} items selected`);
      count.setAttribute("aria-live", "polite");
      content.append(count);
      const selected = element("ul", "giftora-selected-items");
      state.items.forEach((item, index) => {
        const row = element("li", "giftora-selected-item");
        row.append(element("span", "", `${index + 1}. ${item.title}`));
        const remove = element("button", "giftora-remove", "Remove");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${item.title}`);
        remove.addEventListener("click", () => { state.items.splice(index, 1); save(); render(); announce("Gift removed from the box."); });
        row.append(remove); selected.append(row);
      });
      content.append(selected);
      const grid = element("div", "giftora-product-grid");
      content.append(grid);
      if (!products.length) {
        grid.append(element("p", "giftora-empty", "The shop has not selected eligible products yet."));
        return;
      }
      const loading = element("p", "giftora-loading", "Loading eligible gifts…");
      grid.append(loading);
      loadProducts().then(loaded => {
        if (state.step !== 2 || !root.isConnected) return;
        grid.replaceChildren();
        if (!loaded.length) { grid.append(element("p", "giftora-empty", "Eligible gifts could not be loaded. Please refresh and try again.")); return; }
        loaded.forEach(product => {
          const card = element("article", "giftora-product-card");
          addImage(card, product.featured_image || product.images?.[0], "", "giftora-product-image");
          card.append(element("h4", "", product.title));
          const choice = element("select", "giftora-variant");
          choice.setAttribute("aria-label", `Choose ${product.title} variant`);
          const availableVariants = (product.variants || []).filter(variant => variant.available && !boxes.some(box => String(box.variantId) === String(variant.id)));
          availableVariants.forEach(variant => {
            const option = element("option", "", variant.title === "Default Title" ? product.title : `${variant.title} · ${money(variant.price / 100, currency)}`);
            option.value = String(variant.id);
            choice.append(option);
          });
          const preferred = state.variants[product.handle];
          if (availableVariants.some(variant => String(variant.id) === String(preferred))) choice.value = String(preferred);
          choice.addEventListener("change", () => { state.variants[product.handle] = choice.value; save(); });
          if (availableVariants.length > 1) card.append(choice);
          else if (availableVariants.length === 1) state.variants[product.handle] = String(availableVariants[0].id);
          const add = element("button", "giftora-add-product", "Add to box");
          add.type = "button";
          add.disabled = state.items.length >= box.capacity || !availableVariants.length;
          add.addEventListener("click", () => {
            if (state.items.length >= currentBox().capacity) return;
            const variant = availableVariants.find(item => String(item.id) === String(choice.value || state.variants[product.handle]));
            if (!variant) { announce(`No available variants for ${product.title}.`); return; }
            state.items.push({ variantId: String(variant.id), title: product.title + (variant.title === "Default Title" ? "" : ` — ${variant.title}`) });
            save(); render(); announce(`${product.title} added. ${state.items.length} of ${currentBox().capacity} items selected.`);
          });
          card.append(add);
          grid.append(card);
        });
      });
    }
    function renderMessage() {
      const recipientLabel = element("label", "giftora-label", "Recipient name (optional)");
      const recipient = element("input", "giftora-input");
      recipient.type = "text"; recipient.maxLength = 100; recipient.autocomplete = "off";
      recipient.value = state.recipient;
      recipientLabel.append(recipient);
      const messageLabel = element("label", "giftora-label", `Card message${config.cardMessage.required ? " (required)" : " (optional)"}`);
      const message = element("textarea", "giftora-message-input");
      message.maxLength = config.cardMessage.maxLength;
      message.rows = 4;
      message.value = state.message;
      message.setAttribute("aria-describedby", "giftora-message-count");
      messageLabel.append(message);
      const counter = element("span", "giftora-character-count", `${state.message.length} / ${config.cardMessage.maxLength}`);
      counter.id = "giftora-message-count";
      recipient.addEventListener("input", () => { state.recipient = recipient.value; save(); });
      message.addEventListener("input", () => {
        state.message = message.value.slice(0, config.cardMessage.maxLength);
        counter.textContent = `${state.message.length} / ${config.cardMessage.maxLength}`;
        save(); updateControls();
      });
      content.append(recipientLabel, messageLabel, counter);
      if (config.cardMessage.required) {
        const required = element("p", "giftora-required", "A card message is needed to continue.");
        required.hidden = Boolean(state.message.trim());
        message.addEventListener("input", () => { required.hidden = Boolean(state.message.trim()); });
        content.append(required);
      }
    }
    function renderReview() {
      const summary = element("dl", "giftora-review");
      const design = chosenDesign();
      const rows = [["Box", `${currentBox().name} · ${currentBox().capacity} items · ${money(Number(currentBox().price), currency)}`], ["Design", design.name], ["Recipient", state.recipient.trim() || "Not specified"], ...state.items.map((item, index) => [`Item ${index + 1}`, item.title]), ["Card message", state.message.trim() || "No message"]];
      rows.forEach(([term, value]) => { summary.append(element("dt", "", term), element("dd", "", value)); });
      content.append(summary);
    }
    async function addToCart() {
      const box = currentBox();
      if (!box || !numericId(box.variantId) || state.items.length !== box.capacity || (config.cardMessage.required && !state.message.trim())) return;
      checkoutBusy = true; updateControls(); announce("Checking the selected gifts…");
      try {
        const checked = await Promise.all(state.items.map(item => fetch(`${base}variants/${item.variantId}.js`, { credentials: "same-origin" }).then(response => {
          if (!response.ok) throw new Error("A selected gift is no longer available.");
          return response.json();
        })));
        if (checked.some(variant => !variant.available)) throw new Error("A selected gift is sold out. Go back and remove it.");
        const boxResponse = await fetch(`${base}variants/${box.variantId}.js`, { credentials: "same-origin" });
        if (!boxResponse.ok || !(await boxResponse.json()).available) throw new Error("This box size is sold out. Choose another size.");
        const design = chosenDesign();
        const properties = {
          Design: design.name,
          Recipient: state.recipient.trim() || "Not specified",
          "Card message": state.message.trim() || "No message",
          _item_ids: state.items.map(item => item.variantId).join(","),
        };
        state.items.forEach((item, index) => { properties[`Item ${index + 1}`] = item.title; });
        const response = await fetch(`${base}cart/add.js`, {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ items: [{ id: box.variantId, quantity: 1, properties }] }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.description || result.message || "Shopify could not add your gift to the cart.");
        localStorage.removeItem(storageKey);
        location.assign(`${base}cart`);
      } catch (error) {
        checkoutBusy = false;
        updateControls();
        announce(error.message || "Could not add the gift. Your selections are saved so you can try again.");
      }
    }

    back.addEventListener("click", () => { if (state.step > 0) { state.step -= 1; save(); render(); } });
    next.addEventListener("click", () => {
      if (!canContinue()) {
        if (state.step === 0) announce("Link the Gift Box variants in the Giftora admin before using the builder.");
        else if (state.step === 2) announce(`Choose exactly ${currentBox().capacity} items to continue.`);
        else if (state.step === 3) announce("Enter a card message to continue.");
        return;
      }
      if (state.step === 4) { addToCart(); return; }
      state.step += 1; save(); render();
    });
    render();
    announce(steps[state.step] ? `Step ${state.step + 1} of ${steps.length}: ${steps[state.step]}.` : "");
  }

  function start() {
    document.querySelectorAll("[data-giftora-builder]").forEach(root => init(root));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
  document.addEventListener("shopify:section:load", start);
})();
