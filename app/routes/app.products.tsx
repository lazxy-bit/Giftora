import { useEffect, useState, type FormEvent } from "react";
import { useFetcher, useLoaderData, useLocation, useNavigate, useRevalidator, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { GiftoraSetupFrame, isSectionValid, mergeSavedSection, sectionIsDirty, useConfigDraft } from "../components/giftora-setup";
import { parseConfig, type EligibleProduct, type GiftoraConfig } from "../lib/config";
import { getSettings, saveSettingsSection, searchShopifyProducts } from "../lib/settings.server";
import { authenticate } from "../shopify.server";
import { graphql } from "../lib/graphql.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  const settings = await getSettings(session.shop);
  const url = new URL(request.url);
  const search = url.searchParams.get("q")?.trim() || "";
  let products: Awaited<ReturnType<typeof searchShopifyProducts>> = [];
  let productsError = false;
  let currency = "USD";
  try { products = await searchShopifyProducts(admin, search, settings.config.eligibleProducts.map(product => product.id)); }
  catch (error) { productsError = true; console.error("Giftora could not load Shopify products", { shop: session.shop, error }); }
  try {
    const store = await graphql(admin, `#graphql query GiftoraProductCurrency { shop { currencyCode } }`);
    currency = store?.shop?.currencyCode || currency;
  } catch (error) { console.error("Giftora could not load the shop currency", { shop: session.shop, error }); }
  return { shop: session.shop, ...settings, search, currency, productsError, products: products.filter(product => product.id !== settings.config.giftBoxProductId) };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  try {
    const form = await request.formData();
    const patch = JSON.parse(String(form.get("patch") || "{}")) as Partial<GiftoraConfig>;
    const config = await saveSettingsSection(admin, session.shop, "products", patch);
    const settings = await getSettings(session.shop);
    return { ok: true, config, syncedAt: settings.syncedAt, message: "Product eligibility and restrictions saved and synced." };
  } catch (error) {
    console.error("Giftora product restrictions action failed", { error });
    const message = error instanceof Error ? error.message : "Could not save product restrictions.";
    const technical = /Field .*doesn.t exist|Cannot query field|Access denied|Throttled|Internal error|Shopify API request failed/i.test(message);
    return { ok: false, syncedAt: null, message: technical ? "Shopify could not verify the selected products. Your saved settings are unchanged; retry in a moment." : message };
  }
}

export default function ProductsRestrictionsPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const location = useLocation();
  const navigate = useNavigate();
  const { config, setConfig } = useConfigDraft(data.shop, data.config);
  const [search, setSearch] = useState(data.search);
  const busy = fetcher.state !== "idle";
  const activeBoxes = config.boxes.filter(box => box.active);

  useEffect(() => setSearch(data.search), [data.search]);
  useEffect(() => {
    const response = fetcher.data;
    if (response?.ok && response.config) setConfig(current => mergeSavedSection(current, response.config!, "products"));
  }, [fetcher.data, setConfig]);

  function searchProducts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams(location.search);
    if (search.trim()) params.set("q", search.trim()); else params.delete("q");
    navigate(`${location.pathname}?${params.toString()}`);
  }

  function toggleProduct(product: typeof data.products[number]) {
    setConfig(current => {
      const existing = current.eligibleProducts.find(item => item.id === product.id);
      const eligibleProducts = existing
        ? current.eligibleProducts.filter(item => item.id !== product.id)
        : [...current.eligibleProducts, { id: product.id, handle: product.handle, title: product.title, maxQuantity: 20, allowedBoxKeys: activeBoxes.map(box => box.key) }];
      return { ...current, eligibleProducts };
    });
  }

  function updateProduct(id: string, update: Partial<EligibleProduct>) {
    setConfig(current => ({ ...current, eligibleProducts: current.eligibleProducts.map(product => product.id === id ? { ...product, ...update } : product) }));
  }

  async function pickProductsFromShopify() {
    const picker = (window as unknown as { shopify?: { resourcePicker?: (opts: { type: string; multiple: boolean; selectionIds?: Array<{ id: string }> }) => Promise<Array<{ id: string; handle: string; title: string }> | undefined> } }).shopify?.resourcePicker;
    if (!picker) return;
    const picked = await picker({
      type: "product",
      multiple: true,
      selectionIds: config.eligibleProducts.map(p => ({ id: p.id })),
    });
    if (!Array.isArray(picked)) return;
    const existingMap = new Map(config.eligibleProducts.map(p => [p.id, p]));
    const nextProducts = picked
      .filter(p => p.id !== config.giftBoxProductId && p.handle !== "gift-box")
      .map(p => existingMap.get(p.id) || { id: p.id, handle: p.handle, title: p.title, maxQuantity: 20, allowedBoxKeys: activeBoxes.map(b => b.key) });
    setConfig(current => ({ ...current, eligibleProducts: nextProducts }));
    const form = new FormData();
    form.set("patch", JSON.stringify({ eligibleProducts: nextProducts }));
    fetcher.submit(form, { method: "post" });
  }

  function save() {
    const form = new FormData();
    form.set("patch", JSON.stringify({ eligibleProducts: config.eligibleProducts }));
    fetcher.submit(form, { method: "post" });
  }

  const selected = new Map(config.eligibleProducts.map(product => [product.id, product]));
  const maxCapacity = Math.max(0, ...activeBoxes.map(box => box.capacity));

  const savedConfig = fetcher.data?.ok && fetcher.data.config ? fetcher.data.config : data.config;

  const dirty = sectionIsDirty(config, savedConfig, "products");
  return <s-page heading="Manage Products">
    <s-section heading="Products & restrictions">
      <s-paragraph>Search the live Shopify catalog. Only selected, available products appear in the customer builder. You can set a per-product limit and choose which active box sizes allow it.</s-paragraph>
      <s-paragraph>Current active boxes allow up to {maxCapacity} items each. The builder enforces each size’s capacity and each product’s selected quantity limit.</s-paragraph>
      <div style={{ margin: "10px 0 16px" }}>
        <s-button variant="primary" onClick={pickProductsFromShopify}>Pick products from Shopify</s-button>
      </div>
      {data.products.length ? <div className="giftora-product-grid-admin" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(270px,1fr))", gap: 12 }}>
        {data.products.map(product => {
          const selection = selected.get(product.id);
          return <div key={product.id} className="giftora-product-admin-card"><s-section>
            <s-stack gap="base">
              {product.imageUrl && <s-image src={product.imageUrl} alt={product.imageAlt} aspectRatio="4/3" objectFit="cover" />}
              <s-heading>{product.title}</s-heading>
              <s-paragraph>{new Intl.NumberFormat(undefined, { style: "currency", currency: product.currencyCode || data.currency }).format(Number(product.price))} · {product.status} · {product.available ? "Available on storefront" : "Unavailable on storefront"}</s-paragraph>
              <s-checkbox label="Eligible for gift boxes" checked={!!selection} disabled={!product.available && !selection} onChange={() => toggleProduct(product)} />
              {selection && <>
                <s-number-field label="Maximum quantity of this product per box" value={String(selection.maxQuantity)} min={1} max={20} step={1} onInput={event => updateProduct(product.id, { maxQuantity: Number(event.currentTarget.value) })} />
                <s-choice-list label={`Allowed box sizes for ${product.title}`} name={`box-restriction-${product.id}`} values={selection.allowedBoxKeys} onChange={event => updateProduct(product.id, { allowedBoxKeys: Array.from(event.currentTarget.values || []) })}>
                  {activeBoxes.map(box => <s-choice key={box.key} value={box.key}>{box.name} · up to {box.capacity} items</s-choice>)}
                </s-choice-list>
              </>}
            </s-stack>
          </s-section></div>;
        })}
      </div> : <s-banner tone="info">{data.search ? "No Shopify products matched this search." : "No products available yet."}</s-banner>}
    </s-section>
    <s-section heading={`Selected eligible products (${config.eligibleProducts.length})`}>
      {config.eligibleProducts.length ? <s-unordered-list>{config.eligibleProducts.map(product => <s-list-item key={product.id}>{product.title} · max {product.maxQuantity} per box · {product.allowedBoxKeys.length ? config.boxes.filter(box => product.allowedBoxKeys.includes(box.key)).map(box => box.name).join(", ") : "No box sizes allowed"}</s-list-item>)}</s-unordered-list> : <s-banner tone="info">No eligible products found. Choose products above when Shopify products are available.</s-banner>}
    </s-section>
    {fetcher.data && <s-banner tone={fetcher.data.ok ? "success" : "critical"}>{fetcher.data.message}</s-banner>}
    <s-button variant="primary" disabled={busy} loading={busy} onClick={save}>Save product restrictions</s-button>
  </s-page>;
}
