import { useEffect, useState } from "react";
import { Link, useFetcher, useLoaderData, useRevalidator, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { GiftoraSetupFrame, isSectionValid, mergeSavedSection, sectionIsDirty, useConfigDraft } from "../components/giftora-setup";
import { createBoxVariant, createGiftBoxProduct, findGiftBoxProducts, getSettings, linkGiftBoxVariants, saveSettingsSection } from "../lib/settings.server";
import { parseConfig, type GiftBox, type GiftoraConfig } from "../lib/config";
import { authenticate } from "../shopify.server";
import { graphql } from "../lib/graphql.server";
import { enforcePlanConfig, getPlanStatus } from "../lib/plan-access.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  const settings = await getSettings(session.shop);
  const planStatus = await getPlanStatus(admin, session.shop);
  let products: Awaited<ReturnType<typeof findGiftBoxProducts>> = [];
  let productsError = false;
  let currency = "USD";
  try { products = await findGiftBoxProducts(admin, settings.config.giftBoxTitle); }
  catch (error) { productsError = true; console.error("Giftora could not load Gift Box products", { shop: session.shop, error }); }
  try {
    const store = await graphql(admin, `#graphql query GiftoraStoreCurrency { shop { currencyCode } }`);
    currency = store?.shop?.currencyCode || currency;
  } catch (error) { console.error("Giftora could not load the shop currency", { shop: session.shop, error }); }
  return { shop: session.shop, ...settings, products, productsError, currency, planStatus };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  try {
    const form = await request.formData();
    const intent = String(form.get("intent") || "save");
    const config = parseConfig(JSON.parse(String(form.get("config") || "{}")));
    const stored = await getSettings(session.shop);
    const planStatus = await getPlanStatus(admin, session.shop);
    if (config.giftBoxTitle !== stored.config.giftBoxTitle) throw new Error("Save the Gift Box title on General Settings before creating or linking its Shopify product.");
    const boxConfig = { ...stored.config, boxes: config.boxes, giftBoxProductId: config.giftBoxProductId };
    enforcePlanConfig(planStatus, "boxes", intent === "save" ? config : boxConfig, stored.config);
    if (intent === "create-product") {
      if (!boxConfig.boxes.length) throw new Error("Add at least one box size before creating the Gift Box product.");
      const updated = await createGiftBoxProduct(admin, boxConfig);
      const saved = await saveSettingsSection(admin, session.shop, "boxes", { boxes: updated.boxes, giftBoxProductId: updated.giftBoxProductId });
      return { ok: true, config: saved, syncedAt: (await getSettings(session.shop)).syncedAt, message: "The Gift Box product and its size variants were created, linked and synced." };
    }
    if (intent === "link-product") {
      const updated = await linkGiftBoxVariants(admin, String(form.get("productId") || ""), form.getAll("variantId").map(String), boxConfig);
      const saved = await saveSettingsSection(admin, session.shop, "boxes", { boxes: updated.boxes, giftBoxProductId: updated.giftBoxProductId });
      return { ok: true, config: saved, syncedAt: (await getSettings(session.shop)).syncedAt, message: "Gift Box variants were linked and synced." };
    }
    if (intent === "create-variant") {
      const boxKey = String(form.get("boxKey") || "");
      const box = boxConfig.boxes.find(item => item.key === boxKey);
      if (!box || !boxConfig.giftBoxProductId) throw new Error("Choose a linked Gift Box product and a saved box size first.");
      box.variantId = await createBoxVariant(admin, boxConfig.giftBoxProductId, box, boxConfig.giftBoxTitle);
      const saved = await saveSettingsSection(admin, session.shop, "boxes", { boxes: boxConfig.boxes, giftBoxProductId: boxConfig.giftBoxProductId });
      return { ok: true, config: saved, syncedAt: (await getSettings(session.shop)).syncedAt, message: `${box.name} variant created and synced.` };
    }
    if (intent === "upload-image") {
      throw new Error("Custom image uploads are disabled. Boxes use template artwork.");
    }
    const saved = await saveSettingsSection(admin, session.shop, "boxes", { boxes: config.boxes, giftBoxProductId: config.giftBoxProductId });
    return { ok: true, config: saved, syncedAt: (await getSettings(session.shop)).syncedAt, message: "Box sizes and prices saved and synced." };
  } catch (error) {
    console.error("Giftora box-size action failed", { error });
    const message = error instanceof Error ? error.message : "Could not save box sizes.";
    const technical = /Field .*doesn.t exist|Cannot query field|Access denied|Throttled|Internal error|Shopify API request failed/i.test(message);
    return { ok: false, syncedAt: null, message: technical ? "Shopify could not complete that request. Your saved settings are unchanged; retry in a moment." : message };
  }
}

type BoxDraft = Omit<GiftBox, "key">;
const blankBox: BoxDraft = { name: "", capacity: 3, price: 0, variantId: "", active: true, imageUrl: "", description: "" };

export default function BoxSizesPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const { config, setConfig } = useConfigDraft(data.shop, data.config);
  const [selectedProductId, setSelectedProductId] = useState(data.config.giftBoxProductId || data.products[0]?.id || "");
  const [editing, setEditing] = useState<{ key: string | null; draft: BoxDraft } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GiftBox | null>(null);
  const [previewTarget, setPreviewTarget] = useState<GiftBox | null>(null);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    const response = fetcher.data;
    if (!response?.ok || !response.config) return;
    setConfig(current => mergeSavedSection(current, response.config!, "boxes"));
    if (response.config.giftBoxProductId) setSelectedProductId(response.config.giftBoxProductId);
  }, [fetcher.data, setConfig]);

  function submit(intent = "save", extra: Record<string, string | string[]> = {}) {
    const form = new FormData();
    form.set("intent", intent);
    form.set("config", JSON.stringify({ ...config, giftBoxProductId: selectedProductId || config.giftBoxProductId }));
    for (const [key, value] of Object.entries(extra)) Array.isArray(value) ? value.forEach(item => form.append(key, item)) : form.set(key, value);
    fetcher.submit(form, { method: "post" });
  }

  function saveBox() {
    if (!editing) return;
    const name = editing.draft.name.trim();
    if (!name) return;
    if (editing.key) {
      setConfig(current => ({ ...current, boxes: current.boxes.map(box => box.key === editing.key ? { ...box, ...editing.draft, name } : box) }));
    } else {
      const slug = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "box";
      const key = `${slug}-${crypto.randomUUID().slice(0, 8)}`;
      setConfig(current => ({ ...current, boxes: [...current.boxes, { ...editing.draft, name, key }] }));
    }
    setEditing(null);
  }

  function updateVariant(boxKey: string, variantId: string) {
    setConfig(current => ({ ...current, giftBoxProductId: selectedProductId, boxes: current.boxes.map(box => box.key === boxKey ? { ...box, variantId: variantId.split("/").pop() || "" } : box) }));
  }

  const selectedProduct = data.products.find(product => product.id === selectedProductId);
  const linkedCount = config.boxes.filter(box => /^[1-9]\d{0,19}$/.test(box.variantId)).length;
  const activeCount = config.boxes.filter(box => box.active).length;
  const plan = data.planStatus.plan === "unknown" ? "free" : data.planStatus.plan;
  const boxLimit = plan === "pro" ? Infinity : plan === "growth" ? 10 : 3;
  const atLimit = config.boxes.length >= boxLimit;
  const [visibilityWarning, setVisibilityWarning] = useState<string | null>(null);
  const [templateUpgradePrompt, setTemplateUpgradePrompt] = useState<{ name: string; requiredPlan: string } | null>(null);

  const boxTemplates = [
    { id: "everyday", name: "Everyday", capacity: 3, price: 499, tier: "free" as const, description: "Classic everyday gift box." },
    { id: "birthday", name: "Birthday", capacity: 5, price: 799, tier: "free" as const, description: "Celebration-ready birthday box." },
    { id: "thank-you", name: "Thank You", capacity: 3, price: 499, tier: "free" as const, description: "Thoughtful thank-you gift." },
    { id: "diwali", name: "Diwali", capacity: 5, price: 899, tier: "growth" as const, description: "Festive Diwali gifting." },
    { id: "wedding", name: "Wedding", capacity: 7, price: 1299, tier: "growth" as const, description: "Wedding keepsake hamper." },
    { id: "festive-hamper", name: "Festive Hamper", capacity: 7, price: 1199, tier: "growth" as const, description: "Curated holiday hamper." },
    { id: "self-care", name: "Self-care", capacity: 5, price: 799, tier: "growth" as const, description: "Relaxing self-care collection." },
    { id: "corporate", name: "Corporate Gifting", capacity: 7, price: 1499, tier: "pro" as const, description: "Executive client gifting." },
    { id: "anniversary", name: "Anniversary Luxe", capacity: 5, price: 999, tier: "pro" as const, description: "Luxury anniversary box." },
    { id: "baby-shower", name: "Baby Shower", capacity: 5, price: 899, tier: "pro" as const, description: "Sweet baby shower box." },
    { id: "luxury-hamper", name: "Luxury Hamper", capacity: 7, price: 1599, tier: "pro" as const, description: "Grand luxury hamper." },
  ];

  function isTemplateLocked(tier: "free" | "growth" | "pro") {
    if (tier === "free") return false;
    if (tier === "growth") return plan === "free";
    return plan !== "pro";
  }

  function toggleBoxVisibility(boxKey: string) {
    const target = config.boxes.find(b => b.key === boxKey);
    if (!target) return;
    if (target.active && activeCount <= 1) {
      setVisibilityWarning("At least one box must stay Shown so customers can use the storefront widget.");
      return;
    }
    setVisibilityWarning(null);
    setConfig(current => ({
      ...current,
      boxes: current.boxes.map(b => (b.key === boxKey ? { ...b, active: !b.active } : b)),
    }));
  }

  return <s-page heading="Gift boxes">
    <s-section>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Gift boxes</h2>
          <p style={{ margin: "4px 0 0", color: "#6E5673", fontSize: 13 }}>
            {plan === "pro" ? `${config.boxes.length} boxes (Unlimited)` : `${config.boxes.length} of ${boxLimit} boxes used`}
          </p>
        </div>
        {atLimit ? (
          <Link to="/app/plans"><s-button variant="primary">Upgrade to add more</s-button></Link>
        ) : (
          <s-button variant="primary" onClick={() => setEditing({ key: null, draft: { ...blankBox } })}>Add a box</s-button>
        )}
      </div>
    </s-section>

    <s-section heading="Your boxes, shown to customers">
      <s-paragraph>Shown boxes appear in Step 1 of the storefront widget.</s-paragraph>
      {visibilityWarning && <s-banner tone="warning">{visibilityWarning}</s-banner>}
      {config.boxes.length === 0 && (
        <s-banner tone="info">Create your first box to start offering gift boxes to customers.</s-banner>
      )}
      <s-stack gap="base">
        {config.boxes.map(box => {
          const variant = selectedProduct?.variants.nodes.find(item => item.id.split("/").pop() === box.variantId);
          const allowedProducts = config.eligibleProducts.filter(product => product.allowedBoxKeys.includes(box.key));
          return <div key={box.key} className="giftora-box-admin-card"><s-section heading={box.name}>
            <s-stack gap="base">
              {box.imageUrl ? (
                <s-image src={box.imageUrl} alt={box.name} aspectRatio="16/9" objectFit="cover" />
              ) : (
                <div style={{ height: 84, borderRadius: 12, background: "linear-gradient(135deg, #33133D, #5A2161)", display: "flex", alignItems: "center", justifyContent: "center", color: "#E6C564", fontFamily: "Georgia, serif", fontSize: 16 }}>
                  {box.name}
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <s-paragraph>{box.capacity} items · {new Intl.NumberFormat(undefined, { style: "currency", currency: data.currency }).format(box.price)} · {allowedProducts.length} eligible products</s-paragraph>
                {variant && <s-badge tone="success">Linked to Shopify</s-badge>}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, color: "#2D1034", cursor: "pointer" }}>
                  <input type="checkbox" checked={box.active} onChange={() => toggleBoxVisibility(box.key)} />
                  <span>{box.active ? "Shown" : "Hidden"}</span>
                </label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <s-button onClick={() => setEditing({ key: box.key, draft: { name: box.name, capacity: box.capacity, price: box.price, variantId: box.variantId, active: box.active, imageUrl: box.imageUrl, description: box.description } })}>Edit</s-button>
                  {!box.variantId && selectedProduct && <s-button disabled={busy} loading={busy} onClick={() => submit("create-variant", { boxKey: box.key })}>Create Shopify variant</s-button>}
                  <s-button disabled={config.boxes.length <= 1} tone="critical" onClick={() => setDeleteTarget(box)}>Delete</s-button>
                </div>
              </div>
            </s-stack>
          </s-section></div>;
        })}
      </s-stack>
    </s-section>

    <s-section heading="Start from a template">
      <s-paragraph>Pick a template to pre-fill a new box with its name, size, and price.</s-paragraph>
      {templateUpgradePrompt && (
        <s-banner tone="warning">
          The <strong>{templateUpgradePrompt.name}</strong> template requires the <strong>{templateUpgradePrompt.requiredPlan}</strong> plan. <Link to="/app/plans">Upgrade in Plans &amp; Pricing →</Link>
        </s-banner>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 10 }}>
        {boxTemplates.map(tpl => {
          const locked = isTemplateLocked(tpl.tier);
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                if (locked) {
                  setTemplateUpgradePrompt({ name: tpl.name, requiredPlan: tpl.tier === "growth" ? "Growth" : "Pro" });
                  return;
                }
                setTemplateUpgradePrompt(null);
                setEditing({
                  key: null,
                  draft: { name: tpl.name, capacity: tpl.capacity, price: tpl.price, variantId: "", active: true, imageUrl: "", description: tpl.description },
                });
              }}
              style={{
                textAlign: "left",
                padding: "12px 14px",
                borderRadius: 12,
                border: "1px solid #E6DDEA",
                background: locked ? "#FAF7FC" : "#FFFFFF",
                cursor: "pointer",
                opacity: locked ? 0.85 : 1,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <strong style={{ fontSize: 13, color: "#2D1034" }}>{tpl.name}</strong>
                {locked && <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 999, background: "rgba(230, 197, 100, 0.25)", color: "#5C4313" }}>🔒 {tpl.tier === "growth" ? "Growth" : "Pro"}</span>}
              </div>
              <div style={{ fontSize: 11, color: "#6E5673", marginTop: 4 }}>
                {tpl.capacity} items · {new Intl.NumberFormat(undefined, { style: "currency", currency: data.currency }).format(tpl.price)}
              </div>
            </button>
          );
        })}
      </div>
    </s-section>

    <s-section heading="Gift Box product and variants">
      <s-paragraph>This Shopify product is the purchasable box container. Each active Giftora size should map to a distinct variant.</s-paragraph>
      <div style={{ marginBottom: 12 }}><Link to="/app/products"><s-button variant="secondary">Choose eligible products and restrictions</s-button></Link></div>
      {data.productsError && <s-banner tone="warning">Gift Box products could not be loaded from Shopify. Your saved box settings are safe. <s-button onClick={() => revalidator.revalidate()}>Retry</s-button></s-banner>}
      {!data.productsError && data.products.length === 0 && <s-banner tone="info">No Shopify Gift Box product found yet. Create one from your configured box sizes.</s-banner>}
      {data.productsError ? <s-paragraph>Retry the Shopify product lookup before creating or linking a Gift Box product.</s-paragraph> : data.products.length === 0 ? <>
        <s-paragraph>Create the Shopify product from these configured sizes. Giftora will create and link a variant for each size.</s-paragraph>
        <s-button variant="primary" disabled={busy || !config.boxes.length} loading={busy} onClick={() => submit("create-product")}>Create {config.giftBoxTitle} product</s-button>
      </> : <>
        <s-paragraph>Select the product that represents the gift box, then link one distinct variant to every size. Shopify product and variant price changes are applied when you save.</s-paragraph>
        <label>Gift Box product <select value={selectedProductId} onChange={event => { const productId = event.currentTarget.value; setSelectedProductId(productId); setConfig(current => ({ ...current, giftBoxProductId: productId, boxes: current.boxes.map(box => ({ ...box, variantId: "" })) })); }}>
          {data.products.map(product => <option key={product.id} value={product.id}>{product.title} · {product.handle}</option>)}
        </select></label>
        {config.boxes.map(box => <label key={box.key} style={{ display: "block", marginTop: 12 }}>{box.name} variant <select value={box.variantId ? `gid://shopify/ProductVariant/${box.variantId}` : ""} onChange={event => updateVariant(box.key, event.currentTarget.value)}>
          <option value="">Choose a variant</option>
          {selectedProduct?.variants.nodes.map(variant => <option key={variant.id} value={variant.id}>{variant.title} · {variant.price}{variant.availableForSale ? " · Available" : " · Not available"}</option>)}
        </select></label>)}
        <s-button variant="primary" disabled={busy || config.boxes.length === 0 || config.boxes.some(box => !box.variantId) || new Set(config.boxes.map(box => box.variantId)).size !== config.boxes.length} loading={busy} onClick={() => submit("link-product", { productId: selectedProductId, variantId: config.boxes.map(box => `gid://shopify/ProductVariant/${box.variantId}`) })}>Link variants and save prices</s-button>
      </>}
      <s-paragraph>{linkedCount} of {config.boxes.length} sizes have linked variants.</s-paragraph>
    </s-section>

    {fetcher.data && <s-banner tone={fetcher.data.ok ? "success" : "critical"}>{fetcher.data.message}</s-banner>}
    <s-button variant="primary" disabled={busy} loading={busy} onClick={() => submit()}>Save box sizes</s-button>

    {editing && <dialog open aria-labelledby="box-form-heading" style={{ position: "fixed", inset: "50% auto auto 50%", transform: "translate(-50%,-50%)", width: "min(640px,95vw)", maxHeight: "88vh", overflowY: "auto", border: "1px solid #e6ddea", borderRadius: 18, padding: 24, background: "#FDFBF9", boxShadow: "0 18px 70px #39233f30" }}>
      <h2 id="box-form-heading" style={{ marginTop: 0 }}>{editing.key ? "Edit box" : "Add a box"}</h2>
      <s-stack gap="base">
        <div style={{ padding: 14, borderRadius: 12, border: "1px solid #E6DDEA", background: "#fff" }}>
          <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>1. Basics</h3>
          <s-text-field label="Box name" value={editing.draft.name} required maxLength={40} onInput={event => { const value = event.currentTarget.value; setEditing(current => current && ({ ...current, draft: { ...current.draft, name: value } })); }} />
          <s-number-field label={plan === "free" ? "Number of items 🔒 (Growth)" : "Number of items"} disabled={plan === "free"} value={String(editing.draft.capacity)} min={1} max={20} step={1} onInput={event => { const value = Number(event.currentTarget.value); setEditing(current => current && ({ ...current, draft: { ...current.draft, capacity: value } })); }} />
          <s-number-field label={plan === "free" ? `Price (${data.currency}) 🔒 (Growth)` : `Price (${data.currency})`} disabled={plan === "free"} value={String(editing.draft.price)} min={0} step={0.01} onInput={event => { const value = Number(event.currentTarget.value); setEditing(current => current && ({ ...current, draft: { ...current.draft, price: value } })); }} />
          {plan === "free" && (
            <p style={{ margin: "4px 0 8px", fontSize: 12, color: "#6E5673" }}>🔒 Editable prices &amp; capacities require Growth. <Link to="/app/plans">Upgrade plan →</Link></p>
          )}
          <s-text-field label="Description (optional)" value={editing.draft.description} maxLength={200} onInput={event => { const value = event.currentTarget.value; setEditing(current => current && ({ ...current, draft: { ...current.draft, description: value } })); }} />
          <s-checkbox label="Shown to customers" checked={editing.draft.active} onChange={event => { const active = event.currentTarget.checked; setEditing(current => current && ({ ...current, draft: { ...current.draft, active } })); }} />
        </div>

        <div style={{ padding: 14, borderRadius: 12, border: "1px solid #E6DDEA", background: "#fff" }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>2. Box designs</h3>
          <p style={{ margin: "0 0 10px", fontSize: 12, color: "#6E5673" }}>Switch designs on or off. At least one must stay on; if only one is on, the widget skips &ldquo;Choose design&rdquo;.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {config.designs.map(design => (
              <label key={design.key} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 12px", borderRadius: 999, border: "1px solid #E6DDEA", background: "#FAF7FC", fontSize: 12, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={true}
                  disabled={config.designs.length <= 1}
                  onChange={() => {
                    if (config.designs.length <= 1) return;
                    setConfig(current => ({ ...current, designs: current.designs.filter(d => d.key !== design.key) }));
                  }}
                />
                <span>{design.name}</span>
              </label>
            ))}
          </div>
        </div>

        <div style={{ padding: 14, borderRadius: 12, border: "1px solid #E6DDEA", background: "#fff" }}>
          <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>3. Products</h3>
          <p style={{ margin: 0, fontSize: 12, color: "#6E5673" }}>
            {editing.key ? `${config.eligibleProducts.filter(p => p.allowedBoxKeys.includes(editing.key!)).length} eligible products assigned.` : "Save this box first, then assign eligible products."} <Link to="/app/products">Manage products &amp; restrictions →</Link>
          </p>
        </div>

        <div style={{ padding: 14, borderRadius: 12, border: "1px solid #E6DDEA", background: "#F6F1EB" }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>4. Preview</h3>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: 12, borderRadius: 10, background: "#fff", border: "1px solid #E6DDEA" }}>
            <div>
              <strong style={{ color: "#2D1034", fontFamily: "Georgia, serif" }}>{editing.draft.name || "Untitled box"}</strong>
              <div style={{ fontSize: 12, color: "#6E5673" }}>Holds {editing.draft.capacity} items · {editing.draft.active ? "Shown" : "Hidden"}</div>
            </div>
            <strong style={{ color: "#3D1546" }}>{new Intl.NumberFormat(undefined, { style: "currency", currency: data.currency }).format(editing.draft.price || 0)}</strong>
          </div>
        </div>
      </s-stack>
      <div style={{ display: "flex", justifyContent: "end", gap: 8, marginTop: 20 }}><s-button onClick={() => setEditing(null)}>Cancel</s-button><s-button variant="primary" disabled={!editing.draft.name.trim() || (!editing.key && atLimit)} onClick={saveBox}>Save box</s-button></div>
    </dialog>}

    {deleteTarget && <dialog open aria-labelledby="delete-box-heading" style={{ position: "fixed", inset: "50% auto auto 50%", transform: "translate(-50%,-50%)", width: "min(480px,95vw)", border: "1px solid #e6ddea", borderRadius: 18, padding: 24, boxShadow: "0 18px 70px #39233f30" }}>
      <h2 id="delete-box-heading">Delete {deleteTarget.name}?</h2>
      <p>This removes the size from Giftora and the storefront. Its Shopify variant stays in the product so past orders and your catalog history remain intact.</p>
      <div style={{ display: "flex", justifyContent: "end", gap: 8 }}><s-button onClick={() => setDeleteTarget(null)}>Cancel</s-button><s-button tone="critical" onClick={() => { setConfig(current => ({ ...current, boxes: current.boxes.filter(box => box.key !== deleteTarget.key), eligibleProducts: current.eligibleProducts.map(product => ({ ...product, allowedBoxKeys: product.allowedBoxKeys.filter(key => key !== deleteTarget.key) })) })); setDeleteTarget(null); }}>Delete size</s-button></div>
    </dialog>}

    {previewTarget && <dialog open aria-labelledby="box-preview-heading" style={{ position: "fixed", inset: "50% auto auto 50%", transform: "translate(-50%,-50%)", width: "min(560px,95vw)", maxHeight: "90vh", overflow: "auto", border: "1px solid #e6ddea", borderRadius: 18, padding: 24, background: "#FCFAFC", color: "#29252D", boxShadow: "0 18px 70px #39233f30" }}>
      <h2 id="box-preview-heading" style={{ marginTop: 0, font: "500 28px Georgia,serif" }}>{previewTarget.name} preview</h2>
      {previewTarget.imageUrl ? <img src={previewTarget.imageUrl} alt={`${previewTarget.name} gift box`} style={{ width: "100%", maxHeight: 260, objectFit: "cover", borderRadius: 12 }} /> : <div style={{ display: "grid", placeItems: "center", height: 190, borderRadius: 12, background: "#F1EAF5" }}><div aria-hidden="true" style={{ width: 140, height: 90, borderRadius: "10px 10px 14px 14px", background: "#684477", boxShadow: "0 12px 24px #39233f20" }} /></div>}
      <p>{previewTarget.description || "A gift box ready to be filled with thoughtful finds."}</p>
      <s-badge tone={previewTarget.active ? "success" : "warning"}>{previewTarget.active ? "Available to shoppers" : "Hidden from shoppers"}</s-badge>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, margin: "16px 0", padding: 14, borderRadius: 12, background: "#F1EAF5" }}><span>Holds up to {previewTarget.capacity} items</span><strong>{new Intl.NumberFormat(undefined, { style: "currency", currency: data.currency }).format(previewTarget.price)}</strong></div>
      <h3>Eligible products</h3>
      {config.eligibleProducts.filter(product => product.allowedBoxKeys.includes(previewTarget.key)).length ? <ul>{config.eligibleProducts.filter(product => product.allowedBoxKeys.includes(previewTarget.key)).map(product => <li key={product.id}>{product.title} · up to {product.maxQuantity} per box</li>)}</ul> : <s-paragraph>No eligible products are assigned to this size yet.</s-paragraph>}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 20 }}><Link to="/app/products"><s-button variant="secondary">Manage product restrictions</s-button></Link><s-button variant="primary" onClick={() => setPreviewTarget(null)}>Close preview</s-button></div>
    </dialog>}
  </s-page>;
}
