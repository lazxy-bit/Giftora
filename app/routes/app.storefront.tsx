import { useEffect, useState } from "react";
import { useFetcher, useLoaderData, useRevalidator, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { GiftoraSetupFrame, isSectionValid, mergeSavedSection, sectionIsDirty, useConfigDraft } from "../components/giftora-setup";
import { getSettings, saveSettingsSection, searchShopifyProducts } from "../lib/settings.server";
import { giftoraTemplates, parseConfig, type GiftoraConfig, type GiftoraStudio, type GiftoraTemplateId } from "../lib/config";
import { authenticate } from "../shopify.server";
import { enforcePlanConfig, getPlanStatus } from "../lib/plan-access.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  const settings = await getSettings(session.shop);
  const planStatus = await getPlanStatus(admin, session.shop);
  let products: Awaited<ReturnType<typeof searchShopifyProducts>> = [];
  let productsError = false;
  try { products = await searchShopifyProducts(admin, "", settings.config.eligibleProducts.map(product => product.id)); }
  catch (error) { productsError = true; console.error("Giftora could not load selected Shopify products for preview", { shop: session.shop, error }); }
  const selectedIds = new Set(settings.config.eligibleProducts.map(product => product.id));
  const selectedProducts = products.filter(product => selectedIds.has(product.id));
  const storeSlug = session.shop.replace(/\.myshopify\.com$/i, "");
  const extensionId = process.env.SHOPIFY_GIFTORA_EXTENSION_ID || "giftora";
  return { shop: session.shop, ...settings, selectedProducts, productsError, planStatus, themeEditorUrl: `https://admin.shopify.com/store/${storeSlug}/themes/current/editor?template=product&addAppBlockId=${encodeURIComponent(extensionId)}/gift-builder&target=mainSection` };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  try {
    const form = await request.formData();
    const patch = JSON.parse(String(form.get("patch") || "{}")) as Partial<GiftoraConfig>;
    const previous = await getSettings(session.shop);
    const candidate = parseConfig({ ...previous.config, ...patch });
    enforcePlanConfig(await getPlanStatus(admin, session.shop), "storefront", candidate, previous.config);
    const config = await saveSettingsSection(admin, session.shop, "storefront", patch);
    const settings = await getSettings(session.shop);
    return { ok: true, config, syncedAt: settings.syncedAt, message: "Storefront appearance saved and synced." };
  } catch (error) {
    console.error("Giftora storefront settings action failed", { error });
    const message = error instanceof Error ? error.message : "Could not save storefront appearance.";
    const technical = /Field .*doesn.t exist|Cannot query field|Access denied|Throttled|Internal error|Shopify API request failed/i.test(message);
    return { ok: false, syncedAt: null, message: technical ? "Shopify could not sync the storefront settings. Your saved settings are unchanged; retry in a moment." : message };
  }
}

export default function StorefrontPublishPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const { config, setConfig } = useConfigDraft(data.shop, data.config);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const busy = fetcher.state !== "idle";
  const activeBoxes = config.boxes.filter(box => box.active);
  const publishReady = config.enabled && activeBoxes.length > 0 && activeBoxes.every(box => /^[1-9]\d{0,19}$/.test(box.variantId)
    && config.eligibleProducts.filter(product => product.allowedBoxKeys.includes(box.key)).reduce((capacity, product) => capacity + Math.min(product.maxQuantity, box.capacity), 0) >= box.capacity)
    && config.designs.length > 0;
  const savedConfig = fetcher.data?.ok && fetcher.data.config ? fetcher.data.config : data.config;
  const dirty = sectionIsDirty(config, savedConfig, "storefront");
  const studio = config.studio;
  const scheduleValid = !studio.schedule.enabled || Boolean(studio.schedule.startDate && studio.schedule.endDate && studio.schedule.startDate <= studio.schedule.endDate);
  const appearanceValid = isSectionValid(config, "storefront") && scheduleValid;
  const selectedTemplate = giftoraTemplates.find(template => template.id === studio.templateId) || giftoraTemplates[0];

  useEffect(() => {
    const response = fetcher.data;
    if (response?.ok && response.config) setConfig(current => mergeSavedSection(current, response.config!, "storefront"));
  }, [fetcher.data, setConfig]);

  function save() {
    const form = new FormData();
    form.set("patch", JSON.stringify({ accentColor: config.accentColor, designs: config.designs, studio: config.studio }));
    fetcher.submit(form, { method: "post" });
  }

  function designUpdate(index: number, update: Partial<GiftoraConfig["designs"][number]>) {
    setConfig(current => ({ ...current, designs: current.designs.map((design, i) => i === index ? { ...design, ...update } : design) }));
  }

  function updateStudio(update: Partial<GiftoraStudio>) {
    setConfig(current => ({ ...current, studio: { ...current.studio, ...update } }));
  }

  function updateSchedule(update: Partial<GiftoraStudio["schedule"]>) {
    setConfig(current => ({ ...current, studio: { ...current.studio, schedule: { ...current.studio.schedule, ...update } } }));
  }

  const isFreePlan = data.planStatus.plan !== "growth" && data.planStatus.plan !== "pro";
  const isProPlan = data.planStatus.plan === "pro";
  const freeTemplates = new Set(["classic", "minimal", "birthday"]);
  const [upgradePrompt, setUpgradePrompt] = useState(false);
  const [enabledOccasions, setEnabledOccasions] = useState<string[]>(["everyday"]);

  const occasionCatalog = [
    { id: "everyday", name: "Normal / Everyday", tier: "free" as const },
    { id: "birthday", name: "Birthday", tier: "growth" as const },
    { id: "thank-you", name: "Thank You", tier: "growth" as const },
    { id: "self-care", name: "Self-care", tier: "growth" as const },
    { id: "diwali", name: "Diwali", tier: "growth" as const },
    { id: "wedding", name: "Wedding", tier: "growth" as const },
    { id: "festive-hamper", name: "Festive Hamper", tier: "growth" as const },
    { id: "corporate", name: "Corporate Gifting", tier: "pro" as const },
    { id: "anniversary", name: "Anniversary Luxe", tier: "pro" as const },
    { id: "baby-shower", name: "Baby Shower", tier: "pro" as const },
    { id: "luxury-hamper", name: "Luxury Hamper", tier: "pro" as const },
  ];

  function selectTemplate(templateId: GiftoraTemplateId) {
    if (isFreePlan && !freeTemplates.has(templateId)) {
      setUpgradePrompt(true);
      return;
    }
    const template = giftoraTemplates.find(item => item.id === templateId);
    if (!template) return;
    setUpgradePrompt(false);
    setConfig(current => ({ ...current, accentColor: template.color, studio: { ...current.studio, templateId, typography: template.typography, productCardStyle: template.productCardStyle, buttonStyle: template.buttonStyle } }));
  }

  const previewProducts = data.selectedProducts.slice(0, 4);
  const previewStyle = studio.typography === "serif" ? "Georgia, 'Times New Roman', serif" : "Inter, Arial, sans-serif";
  const buttonRadius = studio.buttonStyle === "pill" ? 999 : studio.buttonStyle === "outline" ? 8 : 4;
  const mobile = viewport === "mobile";

  const paletteCatalog = [
    { key: "red-gold", name: "Red & Gold", color: "#9E1B32", tier: "free" as const },
    { key: "pastel-pink", name: "Pastel Pink", color: "#E8B4BC", tier: "free" as const },
    { key: "kraft-brown", name: "Kraft Brown", color: "#B88B5A", tier: "free" as const },
    { key: "royal-plum", name: "Royal Plum & Gold", color: "#4A1954", tier: "growth" as const },
    { key: "emerald-gold", name: "Emerald & Champagne", color: "#1F5E4B", tier: "growth" as const },
    { key: "midnight-velvet", name: "Midnight Velvet", color: "#1E2238", tier: "growth" as const },
    { key: "ivory-pearl", name: "Ivory Pearl", color: "#EDE6DC", tier: "growth" as const },
    { key: "rosewood", name: "Rosewood", color: "#8E4A5A", tier: "growth" as const },
    { key: "obsidian-gold", name: "Obsidian & Gold", color: "#1A161A", tier: "pro" as const },
    { key: "sapphire-silk", name: "Sapphire Silk", color: "#224870", tier: "pro" as const },
  ];

  function togglePalette(p: typeof paletteCatalog[number]) {
    const exists = config.designs.some(d => d.key === p.key || d.name === p.name);
    if (exists) {
      if (config.designs.length <= 1) return;
      setConfig(current => ({ ...current, designs: current.designs.filter(d => d.key !== p.key && d.name !== p.name) }));
    } else {
      setConfig(current => ({ ...current, designs: [...current.designs, { key: p.key, name: p.name, color: p.color }] }));
    }
  }

  return <s-page heading="Design Studio">
    <s-section heading="Box Colour Palettes">
      <s-paragraph>Select which box colour palettes customers can pick in Step 2 of the storefront widget.</s-paragraph>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
        {paletteCatalog.map(p => {
          const locked = (p.tier === "growth" && isFreePlan) || (p.tier === "pro" && !isProPlan);
          const active = !locked && config.designs.some(d => d.key === p.key || d.name === p.name);
          return (
            <div key={p.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "10px 14px", borderRadius: 12, border: active ? "1.5px solid #5A2161" : "1px solid #E6DDEA", background: locked ? "#FAF7FC" : "#FFFFFF" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ width: 22, height: 22, borderRadius: "50%", background: p.color, border: "1px solid rgba(0,0,0,0.12)", flexShrink: 0 }} />
                <div>
                  <strong style={{ fontSize: 13, color: "#2D1034", display: "block" }}>{p.name}</strong>
                  {locked ? (
                    <a href="/app/plans" style={{ fontSize: 11, color: "#7c5c10", textDecoration: "none", fontWeight: 600 }}>🔒 Upgrade to {p.tier === "growth" ? "Growth" : "Pro"}</a>
                  ) : (
                    <span style={{ fontSize: 11, color: "#6E5673" }}>{active ? "Shown to customers" : "Hidden"}</span>
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                checked={active}
                disabled={locked || (active && config.designs.length <= 1)}
                aria-label={`Toggle ${p.name}`}
                onChange={() => !locked && togglePalette(p)}
              />
            </div>
          );
        })}
      </div>
    </s-section>

    <s-section heading="Customer Occasions & Themes">
      <s-paragraph>Choose which occasions shoppers can pick when building a box on the storefront.</s-paragraph>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
        {occasionCatalog.map(occ => {
          const locked = (occ.tier === "growth" && isFreePlan) || (occ.tier === "pro" && !isProPlan);
          const active = !locked && enabledOccasions.includes(occ.id);
          return (
            <div key={occ.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "10px 14px", borderRadius: 12, border: "1px solid #E6DDEA", background: locked ? "#FAF7FC" : "#FFFFFF" }}>
              <div>
                <strong style={{ fontSize: 13, color: "#2D1034", display: "block" }}>{occ.name}</strong>
                {locked ? (
                  <a href="/app/plans" style={{ fontSize: 11, color: "#7c5c10", textDecoration: "none", fontWeight: 600 }}>🔒 Upgrade to {occ.tier === "growth" ? "Growth" : "Pro"}</a>
                ) : (
                  <span style={{ fontSize: 11, color: "#6E5673" }}>{active ? "Visible to customers" : "Hidden"}</span>
                )}
              </div>
              <input
                type="checkbox"
                checked={active}
                disabled={locked}
                aria-label={`Toggle ${occ.name}`}
                onChange={() => {
                  if (locked) return;
                  setEnabledOccasions(prev => prev.includes(occ.id) ? prev.filter(id => id !== occ.id) : [...prev, occ.id]);
                }}
              />
            </div>
          );
        })}
      </div>
    </s-section>

    <s-section heading="Customise the look">
      {isFreePlan && (
        <s-banner tone="info">
          Growth Plan: Advanced Design Studio tuning controls unlock on Growth ($49/month). <a href="/app/plans">View plans →</a>
        </s-banner>
      )}
      <s-color-field label="Brand accent colour" value={config.accentColor} onInput={event => { const accentColor = event.currentTarget.value; setConfig(current => ({ ...current, accentColor })); }} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12, marginTop: 12 }}>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          <span>Widget size {isFreePlan ? "🔒 (Growth)" : ""}</span>
          <select disabled={isFreePlan} value={(studio as any).widgetSize || "medium"} onChange={e => updateStudio({ widgetSize: e.currentTarget.value } as any)}>
            <option value="compact">Compact</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          <span>Widget font {isFreePlan ? "🔒 (Growth)" : ""}</span>
          <select disabled={isFreePlan} value={studio.typography || "serif"} onChange={e => updateStudio({ typography: e.currentTarget.value as any })}>
            <option value="sans">Clean Sans-serif</option>
            <option value="serif">Editorial Serif</option>
          </select>
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          <span>Storefront display {isFreePlan ? "🔒 (Growth)" : ""}</span>
          <select disabled={isFreePlan} value={(studio as any).widgetDisplay || "card"} onChange={e => updateStudio({ widgetDisplay: e.currentTarget.value } as any)}>
            <option value="card">Card &amp; Button</option>
            <option value="icon">Gift Icon Only</option>
          </select>
        </label>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12, marginTop: 12 }}>
        <label>Typography<select value={studio.typography} onChange={event => updateStudio({ typography: event.currentTarget.value as GiftoraStudio["typography"] })}><option value="serif">Refined serif</option><option value="sans">Clean sans serif</option></select></label>
        <label>Product card style<select value={studio.productCardStyle} onChange={event => updateStudio({ productCardStyle: event.currentTarget.value as GiftoraStudio["productCardStyle"] })}><option value="soft">Soft corners</option><option value="framed">Fine frame</option><option value="minimal">Minimal</option></select></label>
        <label>Button style<select value={studio.buttonStyle} onChange={event => updateStudio({ buttonStyle: event.currentTarget.value as GiftoraStudio["buttonStyle"] })}><option value="solid">Solid</option><option value="outline">Outline</option><option value="pill">Pill</option></select></label>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 12, marginTop: 12 }}>
        <s-text-field label="Banner image URL (HTTPS, optional)" value={studio.bannerImageUrl} onInput={event => updateStudio({ bannerImageUrl: event.currentTarget.value })} />
        <s-text-field label="Gift box artwork URL (HTTPS, optional)" value={studio.artworkImageUrl} onInput={event => updateStudio({ artworkImageUrl: event.currentTarget.value })} />
      </div>
    </s-section>

    <s-section heading="Festive theme schedule">
      <s-paragraph>Choose a seasonal template manually, or set a date range for the widget to switch themes automatically. Leave scheduling off to keep the selected template active.</s-paragraph>
      <s-checkbox label="Enable a scheduled theme" checked={studio.schedule.enabled} onChange={event => updateSchedule({ enabled: event.currentTarget.checked })} />
      {studio.schedule.enabled && <>
        <label style={{ display: "block", marginTop: 12 }}>Scheduled theme<select value={studio.schedule.templateId} onChange={event => updateSchedule({ templateId: event.currentTarget.value as GiftoraTemplateId })}>{giftoraTemplates.filter(template => ["diwali", "christmas", "valentines", "holi", "raksha-bandhan"].includes(template.id)).map(template => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12, marginTop: 12 }}>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          <span>Widget size {isFreePlan ? "🔒 (Growth)" : ""}</span>
          <select disabled={isFreePlan} value={(studio as any).widgetSize || "medium"} onChange={e => updateStudio({ widgetSize: e.currentTarget.value } as any)}>
            <option value="compact">Compact</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          <span>Widget font {isFreePlan ? "🔒 (Growth)" : ""}</span>
          <select disabled={isFreePlan} value={studio.typography || "serif"} onChange={e => updateStudio({ typography: e.currentTarget.value as any })}>
            <option value="sans">Clean Sans-serif</option>
            <option value="serif">Editorial Serif</option>
          </select>
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          <span>Storefront display {isFreePlan ? "🔒 (Growth)" : ""}</span>
          <select disabled={isFreePlan} value={(studio as any).widgetDisplay || "card"} onChange={e => updateStudio({ widgetDisplay: e.currentTarget.value } as any)}>
            <option value="card">Card &amp; Button</option>
            <option value="icon">Gift Icon Only</option>
          </select>
        </label>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12, marginTop: 12 }}>
          <label>Start date<input type="date" value={studio.schedule.startDate} onChange={event => updateSchedule({ startDate: event.currentTarget.value })} /></label>
          <label>End date<input type="date" value={studio.schedule.endDate} onChange={event => updateSchedule({ endDate: event.currentTarget.value })} /></label>
        </div>
        <s-checkbox label="Switch themes automatically during this date range" checked={studio.schedule.automatic} onChange={event => updateSchedule({ automatic: event.currentTarget.checked })} />
      </>}
      {studio.schedule.enabled && (!studio.schedule.startDate || !studio.schedule.endDate) && <s-banner tone="warning">Add both dates before saving the schedule.</s-banner>}
      {studio.schedule.enabled && studio.schedule.startDate && studio.schedule.endDate && studio.schedule.startDate > studio.schedule.endDate && <s-banner tone="critical">The end date must be on or after the start date.</s-banner>}
    </s-section>

    <s-section heading="Live preview">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <div><strong>{selectedTemplate.name}</strong><div style={{ color: "#766D7B", fontSize: 13 }}>Preview updates as you edit. {mobile ? "Mobile layout" : "Desktop layout"}</div></div>
        <div style={{ display: "flex", gap: 8 }}><s-button variant={viewport === "desktop" ? "primary" : "secondary"} onClick={() => setViewport("desktop")}>Desktop</s-button><s-button variant={viewport === "mobile" ? "primary" : "secondary"} onClick={() => setViewport("mobile")}>Mobile</s-button></div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", padding: 16, borderRadius: 16, background: "#F1EAF5" }}>
            <div style={{ width: mobile ? "min(360px,100%)" : "100%", maxWidth: 760, border: "1px solid #e6ddea", borderRadius: 18, overflow: "hidden", background: "#FCFAFC", color: "#29252D", fontFamily: previewStyle, boxShadow: "0 10px 30px #39233f13" }}>
          {studio.bannerImageUrl && <img src={studio.bannerImageUrl} alt="Gift builder banner" style={{ display: "block", width: "100%", maxHeight: 180, objectFit: "cover" }} />}
          <div style={{ padding: mobile ? 16 : 24 }}>
            {studio.artworkImageUrl && <img src={studio.artworkImageUrl} alt="Gift box artwork" style={{ width: 72, height: 72, objectFit: "contain", float: "right" }} />}
            <h2 style={{ margin: "0 0 8px", fontSize: mobile ? 24 : 30, color: "#48264F" }}>{config.widgetHeading}</h2>
            <p style={{ margin: "0 0 18px", color: "#766D7B" }}>{config.widgetDescription || config.storefrontDescription}</p>
            <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "repeat(2,minmax(0,1fr))", gap: 10 }}>
              {activeBoxes.map(box => <div key={box.key} style={{ border: `${studio.productCardStyle === "framed" ? 2 : 1}px solid ${studio.productCardStyle === "minimal" ? "#e6ddea" : config.accentColor}`, borderRadius: studio.productCardStyle === "soft" ? 14 : 4, padding: 12, background: "#fff" }}><strong>{box.name}</strong><div style={{ color: "#766D7B", fontSize: 13 }}>{box.capacity} items</div><b style={{ color: config.accentColor }}>{box.price}</b></div>)}
            </div>
            {previewProducts.length ? <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr 1fr" : "repeat(2,minmax(0,1fr))", gap: 10, marginTop: 16 }}>
              {previewProducts.map(product => <div key={product.id} style={{ overflow: "hidden", border: `${studio.productCardStyle === "framed" ? 2 : 1}px solid #e6ddea`, borderRadius: studio.productCardStyle === "soft" ? 14 : 4, background: "#fff" }}>{product.imageUrl && <img src={product.imageUrl} alt={product.imageAlt} style={{ width: "100%", height: 90, objectFit: "cover" }} />}<div style={{ padding: 10, fontSize: 13 }}>{product.title}</div></div>)}
            </div> : data.productsError ? <p role="status">Product preview could not be loaded. <button type="button" onClick={() => revalidator.revalidate()}>Retry</button></p> : <p style={{ color: "#766D7B" }}>Select eligible products to include product cards in your preview.</p>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "16px 0" }}>{config.designs.map(design => <span key={design.id} title={design.name} aria-label={design.name} style={{ width: 28, height: 28, borderRadius: "50%", background: design.color, border: "1px solid #0002" }} />)}</div>
            <button type="button" style={{ marginTop: 4, padding: "12px 20px", border: studio.buttonStyle === "outline" ? `1px solid ${config.accentColor}` : 0, borderRadius: buttonRadius, background: studio.buttonStyle === "outline" ? "transparent" : config.accentColor, color: studio.buttonStyle === "outline" ? config.accentColor : "white", font: "inherit", cursor: "pointer" }}>{config.launchLabel}</button>
          </div>
        </div>
      </div>
    </s-section>

    <s-section heading="Publish to your storefront">
      <s-banner tone={data.syncedAt ? "success" : "warning"}>
        {data.syncedAt ? `Giftora settings last synced at ${new Date(data.syncedAt).toLocaleString()}.` : "Giftora settings have not been synced to the storefront yet."}
      </s-banner>
      <s-paragraph>Save &amp; Publish syncs these theme settings to the app installation. The existing storefront widget reads the published design, template and display controls.</s-paragraph>
      {publishReady ? <s-banner tone="success">Setup checks passed: the builder is enabled, active boxes are linked, product limits can fill each box, and designs are configured.</s-banner> : <s-banner tone="warning">Finish box and product setup before publishing the gift builder.</s-banner>}
      <s-ordered-list>
        <s-list-item>Open Online Store → Themes → Customize.</s-list-item>
        <s-list-item>Choose the template where the builder should appear.</s-list-item>
        <s-list-item>Select Add section, then add a section that accepts blocks. Choose Apps → Gift Builder.</s-list-item>
        <s-list-item>For a floating button, open Theme settings → App embeds, enable Floating Gift Builder, choose its screen position, and save.</s-list-item>
        <s-list-item>Save the theme and make sure the Gift Box product is available on the Online Store channel.</s-list-item>
      </s-ordered-list>
      <s-link href={data.themeEditorUrl} target="_top">Open Shopify Theme Editor</s-link>
    </s-section>

    {fetcher.data && <s-banner tone={fetcher.data.ok ? "success" : "critical"}>{fetcher.data.message}</s-banner>}
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 12 }}>
      <s-button variant="secondary" disabled={busy || !dirty} onClick={() => setConfig(savedConfig)}>Reset unsaved changes</s-button>
      <s-button variant="primary" disabled={busy || !appearanceValid} loading={busy} onClick={save}>Save &amp; Publish</s-button>
    </div>
  </s-page>;
}
