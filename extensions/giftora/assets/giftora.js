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
    const rememberSelections = config.widgetBehavior?.rememberSelections !== false;
    const storageKey = `giftora:builder:v3:${root.dataset.shop}:${currency}`;
    const initial = { step: 0, box: boxes[0].key, design: designs[0].id, items: [], recipient: "", message: "", variants: {} };
    let state = initial;
    try {
      const saved = rememberSelections ? JSON.parse(localStorage.getItem(storageKey)) : null;
      if (saved && typeof saved === "object") state = {
        ...initial, ...saved,
        box: boxes.some(box => box.key === saved.box) ? saved.box : initial.box,
        design: designs.some(design => design.id === saved.design) ? saved.design : initial.design,
        step: Number.isInteger(saved.step) ? Math.max(0, Math.min(4, saved.step)) : 0,
        items: Array.isArray(saved.items) ? saved.items.filter(item => item && validId(item.variantId) && typeof item.title === "string").map(item => ({ ...item, quantity: Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1, handle: String(item.handle || ""), price: Number(item.price || 0) })).slice(0, 20) : [],
        recipient: String(saved.recipient || "").slice(0, 100),
        message: String(saved.message || "").slice(0, config.cardMessage.maxLength),
        variants: saved.variants && typeof saved.variants === "object" ? saved.variants : {},
      };
    } catch { /* start a fresh builder */ }
    if (config.recipientInfo?.enabled === false) state.recipient = "";
    if (!rememberSelections) { try { localStorage.removeItem(storageKey); } catch { /* storage may be unavailable */ } }

    const panel = $(root, ".giftora-panel");
    const launch = $(root, ".giftora-launch");
    const status = $(root, ".giftora-wizard-status");
    const content = $(root, ".giftora-step-content");
    const back = $(root, ".giftora-back");
    const next = $(root, ".giftora-next");
    const close = $(root, ".giftora-close");
    const steps = ["Choose Box", "Choose Design", "Select Products", "Personalise Gift", "Review & Add to Cart"];
    let submitting = false;
    let productData;
    const activeBoxes = boxes.filter(item => item.active !== false);
    const box = () => activeBoxes.find(item => item.key === state.box) || activeBoxes[0] || boxes[0];
    const design = () => designs.find(item => item.id === state.design) || designs[0];
    const allowsBox = (product, key) => Array.isArray(product.allowedBoxKeys) ? product.allowedBoxKeys.includes(key) : true;
    const productsTotal = () => state.items.reduce((total, item) => total + Number(item.price || 0) * item.quantity, 0);
    const giftTotal = () => Number(box().price || 0) + productsTotal();
    const studio = config.studio || {};
    const templates = {
      classic: { color: "#713B61", typography: "serif", card: "soft", button: "solid" },
      minimal: { color: "#594D55", typography: "sans", card: "minimal", button: "outline" },
      birthday: { color: "#A44F70", typography: "serif", card: "soft", button: "pill" },
      "elegant-gold": { color: "#80683F", typography: "serif", card: "framed", button: "solid" },
      wedding: { color: "#8B687A", typography: "serif", card: "minimal", button: "outline" },
      diwali: { color: "#713B61", typography: "serif", card: "framed", button: "solid" },
      christmas: { color: "#6C3F50", typography: "serif", card: "framed", button: "solid" },
      valentines: { color: "#97546B", typography: "serif", card: "soft", button: "pill" },
      holi: { color: "#865273", typography: "sans", card: "soft", button: "pill" },
      "raksha-bandhan": { color: "#8A5A43", typography: "serif", card: "framed", button: "solid" },
    };
    const schedule = studio.schedule || {};
    const today = new Date().toISOString().slice(0, 10);
    const scheduledNow = schedule.enabled && schedule.automatic && schedule.startDate && schedule.endDate && today >= schedule.startDate && today <= schedule.endDate;
    const templateId = scheduledNow ? schedule.templateId : studio.templateId;
    const template = templates[templateId] || templates.classic;
    const validColor = value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
    root.style.setProperty("--giftora-accent", validColor(config.accentColor) && !scheduledNow ? config.accentColor : template.color);
    root.dataset.template = templateId || "classic";
    root.dataset.typography = scheduledNow ? template.typography : studio.typography || template.typography;
    root.dataset.cardStyle = scheduledNow ? template.card : studio.productCardStyle || template.card;
    root.dataset.buttonStyle = scheduledNow ? template.button : studio.buttonStyle || template.button;
    const save = () => {
      if (!rememberSelections) { try { localStorage.removeItem(storageKey); } catch { /* storage may be unavailable */ } return; }
      try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch { status.textContent = "Keep this page open to preserve your selections."; }
    };
    const say = text => { status.textContent = text; };
    const image = (parent, src, className) => {
      if (!src) return;
      try { const url = new URL(src, location.origin); if (url.protocol !== "https:") return; const img = el("img", className); img.src = url.href; img.alt = ""; img.loading = "lazy"; parent.append(img); } catch { /* ignore invalid image URL */ }
    };
    const banner = $(root, ".giftora-studio-banner");
    if (banner && studio.bannerImageUrl) image(banner, studio.bannerImageUrl, "giftora-banner-image");
    const units = () => state.items.reduce((total, item) => total + item.quantity, 0);
    const canContinue = () => state.step === 0 ? !!activeBoxes.length && validId(box().variantId) : state.step === 2 ? units() === box().capacity : state.step === 3 ? (!config.cardMessage.required || !!state.message.trim()) && (config.recipientInfo?.required !== true || !!state.recipient.trim()) : true;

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
      const selectBox = item => {
        if (units() > item.capacity) { say(`Remove ${units() - item.capacity} item(s) before choosing this smaller box.`); return; }
        const disallowed = state.items.find(selected => {
          const product = config.eligibleProducts.find(candidate => candidate.handle === selected.handle);
          return !product || !allowsBox(product, item.key);
        });
        if (disallowed) { say(`Remove ${disallowed.title}; it is not allowed in the ${item.name} box.`); return; }
        state.box = item.key; save(); render();
      };

      const grid = el("div", "giftora-choice-grid");
      if (!activeBoxes.length) grid.append(el("p", "giftora-empty", "No box sizes are currently available. Please check back soon."));
      activeBoxes.forEach(item => {
        const isSelected = item.key === state.box;
        const button = el("button", `giftora-choice giftora-step1-card ${isSelected ? "is-selected" : ""}`);
        button.type = "button"; button.setAttribute("aria-pressed", String(isSelected));
        if (isSelected) button.append(el("span", "giftora-card-selected-badge", "✦ Selected"));
        image(button, item.imageUrl, "giftora-box-image");
        button.append(el("strong", "", item.name), el("span", "", `Holds ${item.capacity} items`));
        if (item.description) button.append(el("span", "giftora-box-description", item.description));
        button.append(el("span", "giftora-price", money(Number(item.price), currency)));
        button.addEventListener("click", () => selectBox(item));
        grid.append(button);
      });
      content.append(grid);
      if (!validId(box().variantId)) {
        const notice = el("p", "giftora-config-required", "Gift Box variants are not linked yet. In Giftora admin, create or link the Gift Box product, save settings, then refresh this page.");
        notice.setAttribute("role", "status");
        content.append(notice);
      }
    }
    let occasions = ["Normal / Everyday"];
    try {
      const parsedOcc = JSON.parse(root.dataset.occasions || "null");
      if (Array.isArray(parsedOcc) && parsedOcc.length) occasions = parsedOcc;
    } catch { /* Use default Normal / Everyday */ }
    if (!state.occasion || !occasions.includes(state.occasion)) state.occasion = occasions[0];

    function occasionPlaceholder(occ) {
      const key = String(occ || "").toLowerCase();
      if (key.includes("birthday")) return "Wishing you a wonderful birthday...";
      if (key.includes("diwali")) return "With warm Diwali wishes...";
      if (key.includes("wedding")) return "Wishing you a lifetime of love and joy...";
      if (key.includes("thank")) return "Thank you so much for everything...";
      if (key.includes("anniversary")) return "Happy Anniversary! Wishing you many more...";
      if (key.includes("baby")) return "Welcome little one! Sending warmest wishes...";
      return "A little something special for you...";
    }

    function chooseDesign() {
      const occWrap = el("div", "giftora-occasion-wrap");
      occWrap.style.cssText = "margin-bottom:14px;";
      occWrap.append(el("p", "giftora-occasion-label", "What's the occasion?"));
      const occPills = el("div", "giftora-card-style-pills");
      occasions.forEach(occ => {
        const pill = el("button", `giftora-card-style-pill${state.occasion === occ ? " is-active" : ""}`, occ);
        pill.type = "button";
        pill.addEventListener("click", () => { state.occasion = occ; save(); render(); });
        occPills.append(pill);
      });
      occWrap.append(occPills);
      content.append(occWrap);
      const summaryPill = el("p", "giftora-design-summary", `${state.occasion} · ${design().name}`);
      summaryPill.style.cssText = "display:inline-block;margin:0 0 12px;padding:4px 12px;border-radius:999px;background:#F3EEF6;color:#48264F;font-size:12px;font-weight:600;";
      content.append(summaryPill);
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
        const response = await fetch(`${base}products/${encodeURIComponent(item.handle)}.js`, { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error(`Could not load ${item.title}.`);
        return response.json();
      }));
      return productData;
    }
    function fillBox() {
      const capacity = box().capacity;
      const summary = el("aside", "giftora-live-summary");
      summary.setAttribute("aria-live", "polite");
      const renderSummary = () => {
        summary.replaceChildren(el("h4", "", "Your gift box"));
        summary.append(el("p", "giftora-count", `${units()} of ${capacity} items selected · ${capacity - units()} remaining`));
        if (state.items.length) {
          const selected = el("ul", "giftora-selected-items");
          state.items.forEach((item, index) => {
            const row = el("li", "giftora-selected-item");
            row.append(el("span", "", `${item.title} × ${item.quantity} · ${money(item.price * item.quantity, currency)}`));
            const remove = el("button", "giftora-remove", "Remove"); remove.type = "button";
            remove.addEventListener("click", () => { state.items.splice(index, 1); save(); render(); });
            row.append(remove); selected.append(row);
          });
          summary.append(selected);
        }
        summary.append(el("p", "giftora-totals", `Box charge: ${money(Number(box().price), currency)}`));
        summary.append(el("p", "giftora-totals", `Selected products: ${money(productsTotal(), currency)}`));
        summary.append(el("strong", "giftora-total", `Total: ${money(giftTotal(), currency)}`));
      };
      renderSummary(); content.append(summary);
      const grid = el("div", "giftora-product-grid"); content.append(grid);
      if (!config.eligibleProducts.length) { grid.append(el("p", "giftora-empty", "The shop has not selected eligible products yet.")); return; }
      grid.append(el("p", "giftora-loading", "Loading eligible gifts…"));
      loadProducts().then(products => {
        if (state.step !== 2 || !root.isConnected) return;
        grid.replaceChildren();
        const permitted = config.eligibleProducts.filter(item => item.id !== config.giftBoxProductId && item.handle !== "gift-box" && allowsBox(item, box().key));
        const permittedHandles = new Set(permitted.map(item => item.handle));
        const visibleProducts = products.filter(product => permittedHandles.has(product.handle));
        if (!visibleProducts.length) { grid.append(el("p", "giftora-empty", `No eligible products are configured for the ${box().name} box.`)); return; }
        visibleProducts.forEach(product => {
          const card = el("article", "giftora-product-card"); image(card, product.featured_image || product.images?.[0], "giftora-product-image");
          card.append(el("h4", "", product.title));
          card.append(el("p", product.available ? "giftora-product-availability" : "giftora-product-availability is-unavailable", product.available ? "Available" : "Currently unavailable"));
          const select = el("select", "giftora-variant"); select.setAttribute("aria-label", `Choose ${product.title} variant`);
          const variants = (product.variants || []).filter(variant => variant.available && !boxes.some(item => String(item.variantId) === String(variant.id)));
          variants.forEach(variant => { const option = el("option", "", `${variant.title === "Default Title" ? product.title : variant.title} · ${money(variant.price / 100, currency)}`); option.value = String(variant.id); select.append(option); });
          if (variants.some(variant => String(variant.id) === String(state.variants[product.handle]))) select.value = String(state.variants[product.handle]);
          select.addEventListener("change", () => { state.variants[product.handle] = select.value; save(); render(); });
          if (variants.length > 1) card.append(select); else if (variants.length === 1) state.variants[product.handle] = String(variants[0].id);
          const variant = () => variants.find(item => String(item.id) === String(select.value || state.variants[product.handle]));
          const chosen = variant();
          const existing = () => state.items.find(item => item.variantId === String(variant()?.id));
          const productUnits = () => state.items.filter(item => item.handle === product.handle).reduce((total, item) => total + item.quantity, 0);
          const eligibility = config.eligibleProducts.find(item => item.handle === product.handle);
          const limit = Math.min(20, Number(eligibility?.maxQuantity || 20));
          const quantity = el("div", "giftora-quantity-control");
          const minus = el("button", "giftora-quantity-button", "−"); minus.type = "button"; minus.setAttribute("aria-label", `Remove one ${product.title}`);
          const quantityValue = el("span", "giftora-quantity-value", String(existing()?.quantity || 0));
          const plus = el("button", "giftora-quantity-button", "+"); plus.type = "button"; plus.setAttribute("aria-label", `Add one ${product.title}`);
          const update = delta => {
            const selectedVariant = variant();
            if (!selectedVariant) { say(`No available variants for ${product.title}.`); return; }
            const row = state.items.find(item => item.variantId === String(selectedVariant.id));
            if (delta > 0 && (units() >= box().capacity || productUnits() >= limit)) { say(productUnits() >= limit ? `The limit for ${product.title} is ${limit} per box.` : "This box is full."); return; }
            if (row) { row.quantity += delta; if (row.quantity <= 0) state.items.splice(state.items.indexOf(row), 1); }
            else if (delta > 0) state.items.push({ variantId: String(selectedVariant.id), title: product.title + (selectedVariant.title === "Default Title" ? "" : ` — ${selectedVariant.title}`), handle: product.handle, quantity: 1, price: Number(selectedVariant.price) / 100 });
            save(); render();
          };
          minus.addEventListener("click", () => update(-1)); plus.addEventListener("click", () => update(1));
          plus.disabled = !chosen || !product.available || units() >= capacity || productUnits() >= limit;
          minus.disabled = !existing();
          quantity.append(minus, quantityValue, plus); card.append(el("p", "giftora-product-price", chosen ? money(Number(chosen.price) / 100, currency) : "Unavailable"), quantity, el("p", "giftora-product-limit", `Max ${limit} per box`));
          grid.append(card);
        });
      }).catch(error => { grid.replaceChildren(el("p", "giftora-empty", error.message || "Could not load eligible products. Refresh and try again.")); });
    }
    function messageStep() {
      let recipient;
      const recipientInfo = config.recipientInfo || { enabled: true, required: false, label: "Recipient name" };
      if (recipientInfo.enabled) {
        const recipientLabel = el("label", "giftora-label", `${recipientInfo.label}${recipientInfo.required ? " (required)" : " (optional)"}`);
        recipient = el("input", "giftora-input"); recipient.maxLength = 100; recipient.value = state.recipient; recipient.required = recipientInfo.required; recipientLabel.append(recipient);
        recipient.addEventListener("input", () => { state.recipient = recipient.value; save(); updateNav(); });
        content.append(recipientLabel);
      }
      const messageLabel = el("label", "giftora-label", `Card message${config.cardMessage.required ? " (required)" : " (optional)"}`);
      const message = el("textarea", "giftora-message-input"); message.maxLength = config.cardMessage.maxLength; message.rows = 4; message.value = state.message; messageLabel.append(message);
      const counter = el("span", "giftora-character-count", `${state.message.length} / ${config.cardMessage.maxLength}`);
      message.addEventListener("input", () => { state.message = message.value.slice(0, config.cardMessage.maxLength); counter.textContent = `${state.message.length} / ${config.cardMessage.maxLength}`; save(); updateNav(); });
      content.append(messageLabel, counter);
    }
    function review() {
      const list = el("dl", "giftora-review");
      [["Box", `${box().name} · ${box().capacity} items`], ["Design", design().name], ["Recipient", state.recipient.trim() || "Not specified"], ...state.items.map((item, index) => [`Gift ${index + 1}`, `${item.title} × ${item.quantity}`]), ["Card message", state.message.trim() || "No message"], ["Fixed box price", money(Number(box().price), currency)], ["Total", money(Number(box().price), currency)]].forEach(([term, value]) => list.append(el("dt", "", term), el("dd", "", value)));
      [...list.querySelectorAll("dt")].forEach(term => {
        if (term.textContent === "Fixed box price" || term.textContent === "Total" || (term.textContent === "Recipient" && config.recipientInfo?.enabled === false)) {
          const value = term.nextElementSibling;
          term.remove();
          value?.remove();
        }
      });
      [["Box charge", money(Number(box().price), currency)], ["Product subtotal", money(productsTotal(), currency)], ["Total", money(giftTotal(), currency)]].forEach(([term, value]) => list.append(el("dt", "", term), el("dd", "", value)));
      content.append(list);
    }
    function render() {
      panel.scrollTop = 0;
      content.replaceChildren(); content.append(el("h3", "giftora-step-title", steps[state.step]));
      if (state.step > 0 && typeof window.renderCode3DGiftBox === "function") {
        const stageWrap = document.createElement("div");
        stageWrap.innerHTML = window.renderCode3DGiftBox({
          size: box()?.name || "medium",
          theme: design()?.name || "Pastel Pink",
          color: design()?.color || "",
          isOpen: state.step > 0,
          items: state.items,
          cardText: state.message || (state.recipient ? `Dear ${state.recipient},` : "with love"),
        });
        content.append(stageWrap);
      }
      if (state.step === 0) chooseBox(); else if (state.step === 1) chooseDesign(); else if (state.step === 2) fillBox(); else if (state.step === 3) messageStep(); else review();
      renderSteps(); updateNav();
      say(`Step ${state.step + 1} of ${steps.length}: ${steps[state.step]}.`);
    }
    async function addToCart() {
      const chosenBox = box();
      if (!validId(chosenBox.variantId) || units() !== chosenBox.capacity || (config.cardMessage.required && !state.message.trim()) || (config.recipientInfo?.required && !state.recipient.trim())) return;
      submitting = true; updateNav(); say("Adding your gift box to the cart…");
      try {
        const selectedHandles = [...new Set(state.items.map(item => item.handle))];
        const freshProducts = await Promise.all(selectedHandles.map(async handle => {
          const product = config.eligibleProducts.find(candidate => candidate.handle === handle);
          if (!product) throw new Error("A selected product is no longer eligible. Remove it and choose another gift.");
          const response = await fetch(`${base}products/${encodeURIComponent(product.handle)}.js`, { credentials: "same-origin", cache: "no-store" });
          if (!response.ok) throw new Error(`${product.title} is no longer available. Remove it and choose another gift.`);
          return response.json();
        }));
        const byHandle = new Map(freshProducts.map(product => [product.handle, product]));
        const quantityByHandle = new Map();
        let priceChanged = false;
        for (const item of state.items) {
          const product = byHandle.get(item.handle);
          const eligibility = config.eligibleProducts.find(candidate => candidate.handle === item.handle);
          if (!eligibility || !allowsBox(eligibility, chosenBox.key)) throw new Error(`${item.title} is not eligible for the selected ${chosenBox.name} box. Remove it and choose another gift.`);
          const variant = product?.variants?.find(candidate => String(candidate.id) === item.variantId && candidate.available);
          if (!product?.available || !variant) throw new Error(`${item.title} is no longer available. Remove it and choose another gift.`);
          quantityByHandle.set(item.handle, (quantityByHandle.get(item.handle) || 0) + item.quantity);
          const limit = Number(eligibility.maxQuantity || 20);
          if ((quantityByHandle.get(item.handle) || 0) > limit) throw new Error(`The current limit for ${product.title} is ${limit} per box. Update your selection.`);
          const currentPrice = Number(variant.price) / 100;
          if (item.price !== currentPrice) priceChanged = true;
          item.price = currentPrice;
        }
        if (units() !== chosenBox.capacity) throw new Error(`Choose exactly ${chosenBox.capacity} items for the selected box.`);
        if (priceChanged) {
          save(); submitting = false; render(); say("A product price changed. Review the updated total before adding your gift to cart."); return;
        }
        const itemUnits = state.items.flatMap(item => Array.from({ length: item.quantity }, () => item));
        const properties = {
          "Box size": chosenBox.name,
          Design: design().name,
          Recipient: config.recipientInfo?.enabled === false ? "Not collected" : state.recipient.trim() || "Not specified",
          ...Object.fromEntries(itemUnits.map((item, index) => [`Item ${index + 1}`, item.title])),
          "Card message": state.message.trim() || "No message",
          _item_ids: itemUnits.map(item => item.variantId).join(","),
        };
        const bundleId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const items = [
          { id: String(chosenBox.variantId), quantity: 1, properties: { ...properties, _giftora_bundle: bundleId } },
        ];
        const response = await fetch(`${base}cart/add.js`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ items }) });
        let result = {};
        try { result = await response.json(); } catch { /* Shopify can return an empty error body. */ }
        if (!response.ok) throw new Error(result.description || result.message || "Shopify could not add the gift to the cart.");
        localStorage.removeItem(storageKey); location.assign(`${base}cart`);
      } catch (error) { submitting = false; updateNav(); say(error.message || "Could not add the gift. Your selections are saved so you can try again."); }
    }
    launch.setAttribute("aria-haspopup", "dialog");
    launch.setAttribute("aria-expanded", "false");
    launch.addEventListener("click", () => { launch.hidden = true; launch.setAttribute("aria-expanded", "true"); panel.showModal(); render(); say(`Step 1 of ${steps.length}: ${steps[0]}.`); });
    close.addEventListener("click", () => panel.close());
    panel.addEventListener("close", () => { launch.hidden = false; launch.setAttribute("aria-expanded", "false"); launch.focus(); });
    back.addEventListener("click", () => { if (state.step > 0) { state.step--; save(); render(); } });
    next.addEventListener("click", () => {
      if (!canContinue()) {
        const recipientRequired = state.step === 3 && config.recipientInfo?.required && !state.recipient.trim();
        say(state.step === 0 ? "Link the Gift Box variants in Giftora settings before using the builder." : state.step === 2 ? `Choose exactly ${box().capacity} items to continue.` : recipientRequired ? "Enter the recipient name to continue." : "Enter a card message to continue.");
        return;
      }
      if (state.step === 4) { addToCart(); return; }
      state.step++; save(); render();
    });
  }
  function scan() { document.querySelectorAll("[data-giftora-builder]").forEach(init); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan); else scan();
  document.addEventListener("shopify:section:load", scan);
})();

/* Pure-Code 3D Isometric Gift Box Helper & Body-Mounted Modal Centering */
(function () {
  function getThemePalette(theme, customColor) {
    const key = String(theme || "").toLowerCase();
    if (key.includes("red")) {
      return { box: "#7A1324", shadow: "#4E0A16", ribbon: "#D4AF37", highlight: "#F5E08E" };
    }
    if (key.includes("kraft") || key.includes("brown")) {
      return { box: "#B88B5A", shadow: "#8F683E", ribbon: "#E5D3B3", highlight: "#FAF2E4" };
    }
    if (customColor && /^#[0-9a-f]{3,8}$/i.test(customColor.trim())) {
      return { box: customColor.trim(), shadow: customColor.trim(), ribbon: "#D4AF37", highlight: "#F5E08E" };
    }
    return { box: "#E8B4BC", shadow: "#C98E98", ribbon: "#DFC29B", highlight: "#F7E8D0" };
  }

  window.renderCode3DGiftBox = function renderCode3DGiftBox(opts) {
    const size = String((opts && opts.size) || "medium").toLowerCase();
    const sizeClass = size.includes("small") ? "is-small" : size.includes("large") ? "is-large" : "is-medium";
    const isOpen = Boolean(opts && opts.isOpen);
    const palette = getThemePalette(opts && opts.theme, opts && opts.color);
    const cardText = (opts && opts.cardText) ? String(opts.cardText).slice(0, 60) : "with love";

    const bowSvg = !isOpen
      ? `<svg viewBox="0 0 120 46" style="position:absolute;top:-34px;left:50%;width:86px;transform:translateX(-50%) translateZ(62px);filter:drop-shadow(0 4px 6px rgba(0,0,0,0.22));pointer-events:none;">
          <defs>
            <linearGradient id="giftoraRibbonGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="${palette.highlight}"/>
              <stop offset="100%" stop-color="${palette.ribbon}"/>
            </linearGradient>
          </defs>
          <path d="M58 26 C35 4, 10 10, 16 26 C22 38, 46 32, 58 26 Z" fill="url(#giftoraRibbonGrad)"/>
          <path d="M62 26 C85 4, 110 10, 104 26 C98 38, 74 32, 62 26 Z" fill="url(#giftoraRibbonGrad)"/>
          <circle cx="60" cy="26" r="7" fill="${palette.ribbon}"/>
        </svg>`
      : "";

    const tissueSvg = isOpen
      ? `<div class="giftora-3d-tissue">
          <svg viewBox="0 0 140 60" style="width:100%;height:100%;">
            <path d="M8 46 Q24 10 48 26 T92 18 T132 44 L126 56 L14 56 Z" fill="#FFFFFF" opacity="0.92"/>
            <path d="M18 48 Q42 16 70 28 T122 44" fill="none" stroke="#EAE1D7" stroke-width="2"/>
          </svg>
        </div>
        <div class="giftora-3d-card-preview">${cardText.replace(/</g, "&lt;")}</div>`
      : "";

    return `
      <div class="giftora-3d-stage" aria-hidden="true">
        <div class="giftora-3d-pedestal"></div>
        <div class="giftora-3d-box-wrap ${sizeClass}${isOpen ? " is-open" : ""}">
          ${tissueSvg}
          <div class="giftora-3d-face giftora-3d-front" style="background:linear-gradient(135deg,${palette.box},${palette.shadow});">
            <span style="position:absolute;left:43%;top:0;width:14%;height:100%;background:linear-gradient(90deg,${palette.ribbon},${palette.highlight},${palette.ribbon});"></span>
          </div>
          <div class="giftora-3d-face giftora-3d-right" style="background:${palette.shadow};"></div>
          <div class="giftora-3d-face giftora-3d-left" style="background:${palette.box};"></div>
          <div class="giftora-3d-lid" style="background:linear-gradient(135deg,${palette.box},${palette.shadow});box-shadow:0 6px 14px rgba(0,0,0,0.18);">
            <span style="position:absolute;left:43%;top:0;width:14%;height:100%;background:linear-gradient(90deg,${palette.ribbon},${palette.highlight},${palette.ribbon});"></span>
          </div>
          ${bowSvg}
        </div>
      </div>
    `;
  };

})();
