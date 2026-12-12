(() => {
  const $ = (root, selector) => root.querySelector(selector);
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const validId = value => /^[1-9]\d{0,19}$/.test(String(value));
  const money = (value, currency) => new Intl.NumberFormat(document.documentElement.lang || "en", { style: "currency", currency }).format(value);

  function init(root) {
    if (root.dataset.ready) return;
    root.dataset.ready = "true";
    let config;
    try { config = JSON.parse(root.dataset.json || "null"); } catch { return; }
    if (!config?.boxes?.length || !config?.designs?.length || !Array.isArray(config.eligibleProducts)) return;

    const boxes = config.boxes;
    const designs = config.designs;
    const currency = root.dataset.currency || "INR";
    const base = root.dataset.root || "/";
    const storageKey = `giftora:builder:v2:${root.dataset.shop}:${currency}`;
    const initial = { step: 0, box: boxes[0].key, design: designs[0].id, items: [], recipient: "", message: "", variants: {} };
    let state = initial;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved && typeof saved === "object") state = {
        ...initial, ...saved,
        box: boxes.some(box => box.key === saved.box) ? saved.box : initial.box,
        design: designs.some(design => design.id === saved.design) ? saved.design : initial.design,
        step: Number.isInteger(saved.step) ? Math.max(0, Math.min(4, saved.step)) : 0,
        items: Array.isArray(saved.items) ? saved.items.filter(item => item && validId(item.variantId) && typeof item.title === "string").slice(0, 20) : [],
        recipient: String(saved.recipient || "").slice(0, 100),
        message: String(saved.message || "").slice(0, config.cardMessage.maxLength),
        variants: saved.variants && typeof saved.variants === "object" ? saved.variants : {},
      };
    } catch { /* start a fresh builder */ }

    const panel = $(root, ".giftora-panel");
    const launch = $(root, ".giftora-launch");
    const status = $(root, ".giftora-wizard-status");
    const content = $(root, ".giftora-step-content");
    const back = $(root, ".giftora-back");
    const next = $(root, ".giftora-next");
    const close = $(root, ".giftora-close");
    const steps = ["Choose box size", "Choose design", "Fill your box", "Card message", "Review"];
    let submitting = false;
    let productData;
    const box = () => boxes.find(item => item.key === state.box) || boxes[0];
    const design = () => designs.find(item => item.id === state.design) || designs[0];
    const save = () => { try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch { status.textContent = "Keep this page open to preserve your selections."; } };
    const say = text => { status.textContent = text; };
    const image = (parent, src, className) => {
      if (!src) return;
      try { const url = new URL(src, location.origin); if (url.protocol !== "https:") return; const img = el("img", className); img.src = url.href; img.alt = ""; img.loading = "lazy"; parent.append(img); } catch { /* ignore invalid image URL */ }
    };
    const canContinue = () => state.step === 0 ? validId(box().variantId) : state.step === 2 ? state.items.length === box().capacity : state.step === 3 ? !config.cardMessage.required || !!state.message.trim() : true;

    function updateNav() {
      back.hidden = state.step === 0;
      next.textContent = state.step === 4 ? root.dataset.buttonText || "Add gift to cart" : state.step === 3 ? "Review your gift" : "Continue";
      next.disabled = submitting || (state.step < 4 && !canContinue());
    }
    function renderSteps() {
      const nav = $(root, ".giftora-steps"); nav.replaceChildren();
      steps.forEach((label, index) => {
        const item = el("span", index === state.step ? "is-current" : index < state.step ? "is-complete" : "", `${index + 1}. ${label}`);
        if (index === state.step) item.setAttribute("aria-current", "step");
        nav.append(item);
      });
    }
    function chooseBox() {
      const grid = el("div", "giftora-choice-grid");
      boxes.forEach(item => {
        const button = el("button", `giftora-choice ${item.key === state.box ? "is-selected" : ""}`);
        button.type = "button"; button.setAttribute("aria-pressed", String(item.key === state.box));
        button.append(el("strong", "", item.name), el("span", "", `Holds ${item.capacity} items`), el("span", "giftora-price", money(Number(item.price), currency)));
        button.addEventListener("click", () => {
          if (state.items.length > item.capacity) { say(`Remove ${state.items.length - item.capacity} item(s) before choosing this smaller box.`); return; }
          state.box = item.key; save(); render();
        });
        grid.append(button);
      });
      content.append(grid);
    }
    function chooseDesign() {
      const preview = el("div", "giftora-box-preview");
      preview.style.setProperty("--giftora-box-color", design().color); image(preview, design().imageUrl, "giftora-design-image"); content.append(preview);
      const grid = el("div", "giftora-design-grid");
      designs.forEach(item => {
        const button = el("button", `giftora-design ${item.id === state.design ? "is-selected" : ""}`);
        button.type = "button"; button.setAttribute("aria-pressed", String(item.id === state.design));
        const swatch = el("span", "giftora-swatch"); swatch.style.backgroundColor = item.color; swatch.setAttribute("aria-hidden", "true");
        button.append(swatch, el("span", "", item.name)); button.addEventListener("click", () => { state.design = item.id; save(); render(); }); grid.append(button);
      });
      content.append(grid);
    }
    async function loadProducts() {
      if (productData) return productData;
      productData = await Promise.all(config.eligibleProducts.map(async item => {
        const response = await fetch(`${base}products/${encodeURIComponent(item.handle)}.js`, { credentials: "same-origin" });
        if (!response.ok) throw new Error(`Could not load ${item.title}.`);
        return response.json();
      }));
      return productData;
    }
    function fillBox() {
      const capacity = box().capacity;
      const count = el("p", "giftora-count", `${state.items.length} of ${capacity} items selected`); count.setAttribute("aria-live", "polite"); content.append(count);
      const selected = el("ul", "giftora-selected-items");
      state.items.forEach((item, index) => {
        const row = el("li", "giftora-selected-item"); row.append(el("span", "", `${index + 1}. ${item.title}`));
        const remove = el("button", "giftora-remove", "Remove"); remove.type = "button"; remove.addEventListener("click", () => { state.items.splice(index, 1); save(); render(); }); row.append(remove); selected.append(row);
      });
      content.append(selected);
      const grid = el("div", "giftora-product-grid"); content.append(grid);
      if (!config.eligibleProducts.length) { grid.append(el("p", "giftora-empty", "The shop has not selected eligible products yet.")); return; }
      grid.append(el("p", "giftora-loading", "Loading eligible gifts…"));
      loadProducts().then(products => {
        if (state.step !== 2 || !root.isConnected) return;
        grid.replaceChildren();
        products.forEach(product => {
          const card = el("article", "giftora-product-card"); image(card, product.featured_image || product.images?.[0], "giftora-product-image");
          card.append(el("h4", "", product.title));
          const select = el("select", "giftora-variant"); select.setAttribute("aria-label", `Choose ${product.title} variant`);
          const variants = (product.variants || []).filter(variant => variant.available && !boxes.some(item => String(item.variantId) === String(variant.id)));
          variants.forEach(variant => { const option = el("option", "", `${variant.title === "Default Title" ? product.title : variant.title} · ${money(variant.price / 100, currency)}`); option.value = String(variant.id); select.append(option); });
          if (variants.some(variant => String(variant.id) === String(state.variants[product.handle]))) select.value = String(state.variants[product.handle]);
          select.addEventListener("change", () => { state.variants[product.handle] = select.value; save(); });
          if (variants.length > 1) card.append(select); else if (variants.length === 1) state.variants[product.handle] = String(variants[0].id);
          const add = el("button", "giftora-add-product", "Add to box"); add.type = "button"; add.disabled = state.items.length >= capacity || !variants.length;
          add.addEventListener("click", () => {
            if (state.items.length >= box().capacity) return;
            const variant = variants.find(item => String(item.id) === String(select.value || state.variants[product.handle]));
            if (!variant) { say(`No available variants for ${product.title}.`); return; }
            state.items.push({ variantId: String(variant.id), title: product.title + (variant.title === "Default Title" ? "" : ` — ${variant.title}`) }); save(); render(); say(`${product.title} added to your box.`);
          });
          card.append(add); grid.append(card);
        });
      }).catch(error => { grid.replaceChildren(el("p", "giftora-empty", error.message || "Could not load eligible products. Refresh and try again.")); });
    }
    function messageStep() {
      const recipientLabel = el("label", "giftora-label", "Recipient name (optional)");
      const recipient = el("input", "giftora-input"); recipient.maxLength = 100; recipient.value = state.recipient; recipientLabel.append(recipient);
      const messageLabel = el("label", "giftora-label", `Card message${config.cardMessage.required ? " (required)" : " (optional)"}`);
      const message = el("textarea", "giftora-message-input"); message.maxLength = config.cardMessage.maxLength; message.rows = 4; message.value = state.message; messageLabel.append(message);
      const counter = el("span", "giftora-character-count", `${state.message.length} / ${config.cardMessage.maxLength}`);
      recipient.addEventListener("input", () => { state.recipient = recipient.value; save(); });
      message.addEventListener("input", () => { state.message = message.value.slice(0, config.cardMessage.maxLength); counter.textContent = `${state.message.length} / ${config.cardMessage.maxLength}`; save(); updateNav(); });
      content.append(recipientLabel, messageLabel, counter);
    }
    function review() {
      const list = el("dl", "giftora-review");
      [["Box", `${box().name} · ${box().capacity} items · ${money(Number(box().price), currency)}`], ["Design", design().name], ["Recipient", state.recipient.trim() || "Not specified"], ...state.items.map((item, index) => [`Gift ${index + 1}`, item.title]), ["Card message", state.message.trim() || "No message"], ["Gift item total", "Each selected gift is added at its listed price"]].forEach(([term, value]) => list.append(el("dt", "", term), el("dd", "", value)));
      content.append(list);
    }
    function render() {
      content.replaceChildren(); content.append(el("h3", "giftora-step-title", steps[state.step]));
      if (state.step === 0) chooseBox(); else if (state.step === 1) chooseDesign(); else if (state.step === 2) fillBox(); else if (state.step === 3) messageStep(); else review();
      renderSteps(); updateNav();
    }
    async function addToCart() {
      const chosenBox = box();
      if (!validId(chosenBox.variantId) || state.items.length !== chosenBox.capacity || (config.cardMessage.required && !state.message.trim())) return;
      submitting = true; updateNav(); say("Adding your gift and selected items to the cart…");
      try {
        const common = { _Giftora_design: design().name, _Giftora_recipient: state.recipient.trim() || "Not specified", _Giftora_message: state.message.trim() || "No message" };
        const items = [{ id: String(chosenBox.variantId), quantity: 1, properties: { ...common, _Giftora_box: chosenBox.name, _Giftora_contents: state.items.map(item => item.title).join(", ") } }, ...state.items.map((item, index) => ({ id: String(item.variantId), quantity: 1, properties: { ...common, _Giftora_box: chosenBox.name, _Giftora_item: `${index + 1} of ${chosenBox.capacity}` } }))];
        const response = await fetch(`${base}cart/add.js`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ items }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.description || result.message || "Shopify could not add the gift to the cart.");
        localStorage.removeItem(storageKey); location.assign(`${base}cart`);
      } catch (error) { submitting = false; updateNav(); say(error.message || "Could not add the gift. Your selections are saved so you can try again."); }
    }
    launch.addEventListener("click", () => { panel.hidden = false; launch.hidden = true; render(); panel.scrollIntoView({ behavior: "smooth", block: "start" }); say(`Step 1 of ${steps.length}: ${steps[0]}.`); });
    close.addEventListener("click", () => { panel.hidden = true; launch.hidden = false; launch.focus(); });
    back.addEventListener("click", () => { if (state.step > 0) { state.step--; save(); render(); } });
    next.addEventListener("click", () => {
      if (!canContinue()) { say(state.step === 0 ? "Link the Gift Box variants in Giftora settings before using the builder." : state.step === 2 ? `Choose exactly ${box().capacity} items to continue.` : "Enter a card message to continue."); return; }
      if (state.step === 4) { addToCart(); return; }
      state.step++; save(); render();
    });
  }
  function scan() { document.querySelectorAll("[data-giftora-builder]").forEach(init); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan); else scan();
  document.addEventListener("shopify:section:load", scan);
})();
