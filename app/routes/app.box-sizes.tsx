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

  const savedConfig = fetcher.data?.ok && fetcher.data.config ? fetcher.data.config : data.config;

  const dirty = sectionIsDirty(config, savedConfig, "boxes");
  return <GiftoraSetupFrame section="boxes" config={config} syncedAt={fetcher.data?.ok ? fetcher.data.syncedAt : data.syncedAt} canContinue={isSectionValid(config, "boxes") && !dirty} dirty={dirty}>
    <s-section heading="Box sizes & pricing">
      <s-paragraph>Manage the sizes shoppers can choose, how many products each box holds, and the fixed box charge. Product eligibility and per-size restrictions are managed in the next setup step.</s-paragraph>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0 18px" }}>
        <s-badge tone="info">{config.boxes.length} sizes</s-badge>
        <s-badge tone="success">{activeCount} active</s-badge>
        <s-badge tone={linkedCount === config.boxes.length && config.boxes.length > 0 ? "success" : "warning"}>{linkedCount} linked to Shopify</s-badge>
      </div>
      {config.boxes.length === 0 && <s-banner tone="info">No box sizes configured yet. Add a box size to begin.</s-banner>}
      <s-stack gap="base">
        {config.boxes.map(box => {
          const variant = selectedProduct?.variants.nodes.find(item => item.id.split("/").pop() === box.variantId);
          const allowedProducts = config.eligibleProducts.filter(product => product.allowedBoxKeys.includes(box.key));
          return <div key={box.key} className="giftora-box-admin-card"><s-section heading={box.name}>
            <s-stack gap="base">
              {box.imageUrl && <s-image src={box.imageUrl} alt={box.name} aspectRatio="16/9" objectFit="cover" />}
              <s-paragraph>{box.capacity} items · {new Intl.NumberFormat(undefined, { style: "currency", currency: data.currency }).format(box.price)} · {box.active ? "Enabled" : "Disabled"}</s-paragraph>
              {box.description && <s-paragraph>{box.description}</s-paragraph>}
              <s-paragraph>{allowedProducts.length ? `${allowedProducts.length} eligible products: ${allowedProducts.slice(0, 3).map(product => product.title).join(", ")}${allowedProducts.length > 3 ? `, +${allowedProducts.length - 3} more` : ""}` : "No products currently allow this box size."}</s-paragraph>
              {variant ? <s-banner tone="success">Linked to Shopify variant {variant.title} at {variant.price}.</s-banner> : <s-banner tone={box.active ? "warning" : "info"}>{box.active ? "No variant linked. This size cannot be purchased yet." : "Disabled size."}</s-banner>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <s-button onClick={() => setPreviewTarget(box)}>Preview</s-button>
                <s-button onClick={() => setEditing({ key: box.key, draft: { name: box.name, capacity: box.capacity, price: box.price, variantId: box.variantId, active: box.active, imageUrl: box.imageUrl, description: box.description } })}>Edit</s-button>
                {!box.variantId && selectedProduct && <s-button disabled={busy} loading={busy} onClick={() => submit("create-variant", { boxKey: box.key })}>Create Shopify variant</s-button>}
                <s-button disabled={config.boxes.length <= 1} tone="critical" onClick={() => setDeleteTarget(box)}>Delete</s-button>
              </div>
            </s-stack>
          </s-section></div>;
        })}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginTop: 12 }}>
        <s-button variant="primary" disabled={config.boxes.length >= (data.planStatus.plan !== "growth" && data.planStatus.plan !== "pro" ? 3 : 20)} onClick={() => setEditing({ key: null, draft: { ...blankBox } })}>Add box size</s-button>
        {data.planStatus.plan !== "growth" && data.planStatus.plan !== "pro" && config.boxes.length >= 3 && (
          <span style={{ fontSize: 12, color: "#5A2161" }}>Upgrade to Growth ($49/mo) to add up to 20 box sizes. <a href="/app/plans">View plans →</a></span>
        )}
      </div>
      </s-stack>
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

    {editing && <dialog open aria-labelledby="box-form-heading" style={{ position: "fixed", inset: "50% auto auto 50%", transform: "translate(-50%,-50%)", width: "min(600px,95vw)", border: "1px solid #e6ddea", borderRadius: 18, padding: 24, boxShadow: "0 18px 70px #39233f30" }}>
      <h2 id="box-form-heading">{editing.key ? "Edit box size" : "Add box size"}</h2>
      <s-stack gap="base">
        <s-text-field label="Box name" value={editing.draft.name} required maxLength={40} onInput={event => { const value = event.currentTarget.value; setEditing(current => current && ({ ...current, draft: { ...current.draft, name: value } })); }} />
        <s-number-field label={data.planStatus.plan !== "growth" && data.planStatus.plan !== "pro" ? "Maximum product capacity 🔒 (Growth)" : "Maximum product capacity"} disabled={data.planStatus.plan !== "growth" && data.planStatus.plan !== "pro"} value={String(editing.draft.capacity)} min={1} max={20} step={1} onInput={event => { const value = Number(event.currentTarget.value); setEditing(current => current && ({ ...current, draft: { ...current.draft, capacity: value } })); }} />
        <s-number-field label={data.planStatus.plan !== "growth" && data.planStatus.plan !== "pro" ? "Fixed box price 🔒 (Growth)" : "Fixed box price"} disabled={data.planStatus.plan !== "growth" && data.planStatus.plan !== "pro"} value={String(editing.draft.price)} min={0} step={0.01} onInput={event => { const value = Number(event.currentTarget.value); setEditing(current => current && ({ ...current, draft: { ...current.draft, price: value } })); }} />
        {data.planStatus.plan !== "growth" && data.planStatus.plan !== "pro" && (
          <p style={{ margin: "4px 0 8px", fontSize: 12, color: "#6E5673" }}>🔒 Editable prices &amp; capacities require Growth. <a href="/app/plans">Upgrade plan →</a></p>
        )}
        <s-text-field label="Box image URL (HTTPS, optional)" value={editing.draft.imageUrl} onInput={event => { const value = event.currentTarget.value; setEditing(current => current && ({ ...current, draft: { ...current.draft, imageUrl: value } })); }} />
        <s-text-field label="Description (optional)" value={editing.draft.description} maxLength={200} onInput={event => { const value = event.currentTarget.value; setEditing(current => current && ({ ...current, draft: { ...current.draft, description: value } })); }} />
        <s-checkbox label="Enable this box size" checked={editing.draft.active} onChange={event => { const active = event.currentTarget.checked; setEditing(current => current && ({ ...current, draft: { ...current.draft, active } })); }} />
      </s-stack>
      <div style={{ display: "flex", justifyContent: "end", gap: 8, marginTop: 20 }}><s-button onClick={() => setEditing(null)}>Cancel</s-button><s-button variant="primary" disabled={!editing.draft.name.trim() || config.boxes.length >= 20 && !editing.key} onClick={saveBox}>Save box</s-button></div>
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
  </GiftoraSetupFrame>;
}
