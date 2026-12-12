import { useEffect, useState } from "react";
import { useFetcher, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { createGiftBoxProduct, ensureStorefrontSettings, findGiftBoxProducts, getSettings, linkGiftBoxVariants, saveSettings } from "../lib/settings.server";
import type { GiftoraConfig } from "../lib/config";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  const [settings, products] = await Promise.all([
    getSettings(session.shop),
    findGiftBoxProducts(admin),
  ]);
  if (settings.hasSavedSettings) {
    await ensureStorefrontSettings(admin, session.shop, settings.config);
  }
  return { ...settings, products };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  try {
    const form = await request.formData();
    const config = JSON.parse(String(form.get("config")));
    const intent = String(form.get("intent") || "save");
    if (intent === "create") {
      const updated = await createGiftBoxProduct(admin, config);
      await saveSettings(admin, session.shop, updated);
      return { ok: true, config: updated, message: "Gift Box was created and its three variants are linked and synced." };
    }
    if (intent === "link") {
      const updated = await linkGiftBoxVariants(admin, String(form.get("productId") || ""), form.getAll("variantId").map(String), config);
      await saveSettings(admin, session.shop, updated);
      return { ok: true, config: updated, message: "Gift Box variants are linked and synced." };
    }
    await saveSettings(admin, session.shop, config);
    return { ok: true, config, message: "Settings saved and synced to your storefront." };
  } catch (error) {
    console.error("Giftora settings update failed", { shop: session.shop, error: String(error) });
    return { ok: false, message: error instanceof Error ? error.message : "Could not update Giftora settings." };
  }
}

declare global {
  interface Window { shopify?: { resourcePicker: (options: { type: "product"; action: "select"; multiple: true; selectionIds?: { id: string }[] }) => Promise<{ id: string; title: string; handle: string }[] | undefined> } }
}

export default function Settings() {
  const data = useLoaderData<typeof loader>();
  return <SettingsForm key={JSON.stringify(data.config)} data={data} />;
}

function SettingsForm({ data }: { data: Awaited<ReturnType<typeof loader>> }) {
  const [config, setConfig] = useState<GiftoraConfig>(data.config);
  const [productId, setProductId] = useState(data.products[0]?.id || "");
  const [variantIds, setVariantIds] = useState<string[]>(data.config.boxes.map(box => box.variantId ? `gid://shopify/ProductVariant/${box.variantId}` : ""));
  const fetcher = useFetcher<typeof action>();
  const busy = fetcher.state !== "idle";
  const selectedGiftBox = data.products.find(product => product.id === productId);

  useEffect(() => {
    if (!fetcher.data?.ok) return;
    setConfig(fetcher.data.config);
    setVariantIds(fetcher.data.config.boxes.map((box: GiftoraConfig["boxes"][number]) => box.variantId ? `gid://shopify/ProductVariant/${box.variantId}` : ""));
  }, [fetcher.data]);

  function boxField(index: number, key: "name" | "capacity" | "price" | "active" | "imageUrl" | "description", value: string | number | boolean) {
    setConfig(current => ({ ...current, boxes: current.boxes.map((box, i) => i === index ? { ...box, [key]: value } : box) }));
  }
  function designField(index: number, key: "name" | "color" | "imageUrl", value: string) {
    setConfig(current => ({ ...current, designs: current.designs.map((design, i) => i === index ? { ...design, [key]: value } : design) }));
  }
  async function chooseProducts() {
    try {
      const chosen = await window.shopify?.resourcePicker({ type: "product", action: "select", multiple: true, selectionIds: config.eligibleProducts.map(product => ({ id: product.id })) });
      if (chosen) setConfig(current => ({ ...current, eligibleProducts: chosen.map(product => ({ ...product, maxQuantity: current.eligibleProducts.find(existing => existing.id === product.id)?.maxQuantity ?? 20 })) }));
    } catch (error) {
      console.error("Shopify product picker failed", error);
    }
  }
  function submit(intent: string, extra: Record<string, string | string[]> = {}) {
    const form = new FormData();
    form.set("intent", intent);
    form.set("config", JSON.stringify(config));
    for (const [key, value] of Object.entries(extra)) {
      if (Array.isArray(value)) value.forEach(item => form.append(key, item));
      else form.set(key, value);
    }
    fetcher.submit(form, { method: "post" });
  }

  return <s-page heading="Giftora · Gift Builder">
    <s-section heading="Create a gift for your loved one">
      <s-paragraph>Set up active box sizes, designs, eligible products and per product quantity limits. Shoppers choose a size, build a box, review the live total, and add the box and contents to the Shopify cart.</s-paragraph>
      <s-paragraph>The Gift Box product is the checkout item behind the widget. Giftora tags it gift-box. Remove it from manually curated Featured collections; for automatic collections, exclude products tagged gift-box. Keep it active and available on the Online Store so the builder can add it to cart.</s-paragraph>
    </s-section>
    {fetcher.data && <s-banner tone={fetcher.data.ok ? "success" : "critical"}>{fetcher.data.message}</s-banner>}
    {!data.syncedAt && <s-banner tone="info">Save settings after linking your Gift Box variants to sync the builder to your storefront.</s-banner>}

    <s-section heading="Box sizes">
      <s-paragraph>Prices use your store currency. Each size needs its own Gift Box variant.</s-paragraph>
      <s-stack gap="base">
        {config.boxes.map((box, index) => <s-section key={box.key} heading={box.name}>
          <s-stack gap="base">
            <s-text-field label="Name" value={box.name} required onInput={event => boxField(index, "name", event.currentTarget.value)} />
            <s-checkbox label="Show this box size to customers" checked={box.active} onChange={event => boxField(index, "active", event.currentTarget.checked)} />
            <s-number-field label="Capacity (items)" value={String(box.capacity)} min={1} max={20} step={1} onInput={event => boxField(index, "capacity", Number(event.currentTarget.value))} />
            <s-number-field label="Price in store currency" value={String(box.price)} min={0} step={0.01} onInput={event => boxField(index, "price", Number(event.currentTarget.value))} />
            <s-text-field label="Description (optional)" value={box.description} onInput={event => boxField(index, "description", event.currentTarget.value)} />
            <s-text-field label="Box image URL (HTTPS, optional)" value={box.imageUrl} onInput={event => boxField(index, "imageUrl", event.currentTarget.value)} />
          </s-stack>
        </s-section>)}
        <s-button variant="primary" disabled={busy} loading={busy} onClick={() => submit("create")}>Create Gift Box product</s-button>
      </s-stack>
    </s-section>

    {data.products.length > 0 && <s-section heading="Or link an existing Gift Box product">
      <s-paragraph>Choose a matching variant for each size. Saving updates those variant prices to match the box prices above.</s-paragraph>
      <s-stack gap="base">
        <label>Gift Box product<select value={productId} onChange={event => { setProductId(event.currentTarget.value); setVariantIds(["", "", ""]); }}>
          {data.products.map(product => <option key={product.id} value={product.id}>{product.title} · {product.handle}</option>)}
        </select></label>
        {config.boxes.map((box, index) => <label key={box.key}>{box.name} variant<select value={variantIds[index]} onChange={event => setVariantIds(current => current.map((id, i) => i === index ? event.currentTarget.value : id))}>
          <option value="">Choose {box.name}</option>
          {selectedGiftBox?.variants.nodes.map(variant => <option key={variant.id} value={variant.id}>{variant.title} · {variant.price}</option>)}
        </select></label>)}
        <s-button disabled={busy || variantIds.some(id => !id) || new Set(variantIds).size !== 3} loading={busy} onClick={() => submit("link", { productId, variantId: variantIds })}>Link existing Gift Box variants</s-button>
      </s-stack>
    </s-section>}

    <s-section heading="Box designs">
      <s-stack gap="base">
        {config.designs.map((design, index) => <s-section key={design.id} heading={design.name}>
          <s-stack gap="base">
            <s-text-field label="Design name" value={design.name} required onInput={event => designField(index, "name", event.currentTarget.value)} />
            <s-color-field label="Swatch colour" value={design.color} onInput={event => designField(index, "color", event.currentTarget.value)} />
            <s-text-field label="Preview image URL (optional)" value={design.imageUrl} onInput={event => designField(index, "imageUrl", event.currentTarget.value)} />
            <s-button disabled={config.designs.length <= 1 || busy} onClick={() => setConfig(current => ({ ...current, designs: current.designs.filter((_, i) => i !== index) }))}>Remove design</s-button>
          </s-stack>
        </s-section>)}
        <s-button disabled={config.designs.length >= 20 || busy} onClick={() => setConfig(current => ({ ...current, designs: [...current.designs, { id: `design-${Date.now()}`, name: "New design", color: "#B4233D", imageUrl: "" }] }))}>Add design</s-button>
      </s-stack>
    </s-section>

    <s-section heading="Eligible products">
      <s-paragraph>Only selected products appear in the gift builder. Select products from your Shopify catalog.</s-paragraph>
      <s-button onClick={chooseProducts}>Choose eligible products</s-button>
      {config.eligibleProducts.length ? <ul>{config.eligibleProducts.map((product, index) => <li key={product.id}>
        <s-stack gap="base">
          <s-paragraph>{product.title} · /products/{product.handle}</s-paragraph>
          <s-number-field label={`Maximum quantity per box for ${product.title}`} value={String(product.maxQuantity)} min={1} max={20} step={1} onInput={event => setConfig(current => ({ ...current, eligibleProducts: current.eligibleProducts.map((item, itemIndex) => itemIndex === index ? { ...item, maxQuantity: Number(event.currentTarget.value) } : item) }))} />
        </s-stack>
      </li>)}</ul> : <s-paragraph>No eligible products selected yet.</s-paragraph>}
    </s-section>

    <s-section heading="Card message">
      <s-stack gap="base">
        <s-number-field label="Maximum message length" value={String(config.cardMessage.maxLength)} min={1} max={1000} step={1} onInput={event => setConfig(current => ({ ...current, cardMessage: { ...current.cardMessage, maxLength: Number(event.currentTarget.value) } }))} />
        <s-checkbox label="Require a card message" checked={config.cardMessage.required} onChange={event => setConfig(current => ({ ...current, cardMessage: { ...current.cardMessage, required: event.currentTarget.checked } }))} />
      </s-stack>
    </s-section>

    <s-button variant="primary" disabled={busy} loading={busy} onClick={() => submit("save")}>Save settings</s-button>
  </s-page>;
}
