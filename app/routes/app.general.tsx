import { useEffect, useState } from "react";
import { useFetcher, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { GiftoraSetupFrame, isSectionValid, mergeSavedSection, sectionIsDirty, useConfigDraft } from "../components/giftora-setup";
import { getSettings, saveSettingsSection } from "../lib/settings.server";
import type { GiftoraConfig } from "../lib/config";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const storeSlug = session.shop.replace(/\.myshopify\.com$/i, "");
  return { shop: session.shop, themeEditorUrl: `https://admin.shopify.com/store/${storeSlug}/themes/current/editor`, ...(await getSettings(session.shop)) };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  try {
    const form = await request.formData();
    const patch = JSON.parse(String(form.get("patch") || "{}")) as Partial<GiftoraConfig>;
    const config = await saveSettingsSection(admin, session.shop, "general", patch);
    const settings = await getSettings(session.shop);
    return { ok: true, config, syncedAt: settings.syncedAt, message: "General settings saved and synced to the storefront." };
  } catch (error) {
    console.error("Giftora general settings action failed", { error });
    const message = error instanceof Error ? error.message : "Could not save general settings.";
    const technical = /Field .*doesn.t exist|Cannot query field|Access denied|Throttled|Internal error|Shopify API request failed/i.test(message);
    return { ok: false, syncedAt: null, message: technical ? "Shopify could not sync the settings. Your saved configuration is unchanged; retry in a moment." : message };
  }
}

export default function GeneralSettings() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const { config, setConfig } = useConfigDraft(data.shop, data.config);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    const response = fetcher.data;
    if (response?.ok && response.config) setConfig(current => mergeSavedSection(current, response.config!, "general"));
  }, [fetcher.data, setConfig]);

  function submit() {
    const form = new FormData();
    form.set("patch", JSON.stringify({
      enabled: config.enabled,
      giftBoxTitle: config.giftBoxTitle,
      storefrontDescription: config.storefrontDescription,
      widgetHeading: config.widgetHeading,
      widgetDescription: config.widgetDescription,
      launchLabel: config.launchLabel,
      buttonLabel: config.buttonLabel,
      cardMessage: config.cardMessage,
      recipientInfo: config.recipientInfo,
      widgetBehavior: config.widgetBehavior,
    }));
    fetcher.submit(form, { method: "post" });
  }

  const savedConfig = fetcher.data?.ok && fetcher.data.config ? fetcher.data.config : data.config;

  const dirty = sectionIsDirty(config, savedConfig, "general");
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "mobile">("desktop");
  const storeSlug = data.shop.replace(/\.myshopify\.com$/i, "");
  const themeEditorUrl = `https://admin.shopify.com/store/${storeSlug}/themes/current/editor`;
  return <s-page heading="Widget Settings">
    <s-section heading="App activation and box identity">
      <s-paragraph>Control whether shoppers can open the builder and set the name used for the purchasable Gift Box product.</s-paragraph>
      <s-stack gap="base">
        <s-checkbox label="Enable Gift Box Builder for shoppers" checked={config.enabled} onChange={event => { const enabled = event.currentTarget.checked; setConfig(current => ({ ...current, enabled })); }} />
        <s-text-field label="Gift Box product title" value={config.giftBoxTitle} maxLength={80} required onInput={event => { const giftBoxTitle = event.currentTarget.value; setConfig(current => ({ ...current, giftBoxTitle })); }} />
      </s-stack>
    </s-section>

    <s-section heading="Customer-facing text">
      <s-paragraph>These labels and descriptions appear in the storefront builder.</s-paragraph>
      <s-stack gap="base">
        <s-text-field label="Storefront description" value={config.storefrontDescription} maxLength={500} required onInput={event => { const storefrontDescription = event.currentTarget.value; setConfig(current => ({ ...current, storefrontDescription })); }} />
        <s-text-field label="Builder heading" value={config.widgetHeading} maxLength={100} required onInput={event => { const widgetHeading = event.currentTarget.value; setConfig(current => ({ ...current, widgetHeading })); }} />
        <s-text-field label="Builder description" value={config.widgetDescription} maxLength={300} required onInput={event => { const widgetDescription = event.currentTarget.value; setConfig(current => ({ ...current, widgetDescription })); }} />
        <s-text-field label="Launch button text" value={config.launchLabel} maxLength={50} required onInput={event => { const launchLabel = event.currentTarget.value; setConfig(current => ({ ...current, launchLabel })); }} />
        <s-text-field label="Add to cart button text" value={config.buttonLabel} maxLength={50} required onInput={event => { const buttonLabel = event.currentTarget.value; setConfig(current => ({ ...current, buttonLabel })); }} />
      </s-stack>
    </s-section>

    <s-section heading="Gift message">
      <s-stack gap="base">
        <s-number-field label="Maximum message length" value={String(config.cardMessage.maxLength)} min={1} max={1000} step={1} onInput={event => { const maxLength = Number(event.currentTarget.value); setConfig(current => ({ ...current, cardMessage: { ...current.cardMessage, maxLength } })); }} />
        <s-checkbox label="Require a gift message" checked={config.cardMessage.required} onChange={event => { const required = event.currentTarget.checked; setConfig(current => ({ ...current, cardMessage: { ...current.cardMessage, required } })); }} />
      </s-stack>
    </s-section>

    <s-section heading="Recipient information">
      <s-paragraph>Choose whether the customer can include a recipient name with the gift.</s-paragraph>
      <s-stack gap="base">
        <s-checkbox label="Ask for a recipient name" checked={config.recipientInfo.enabled} onChange={event => { const enabled = event.currentTarget.checked; setConfig(current => ({ ...current, recipientInfo: { ...current.recipientInfo, enabled, required: enabled && current.recipientInfo.required } })); }} />
        <s-text-field label="Recipient field label" value={config.recipientInfo.label} maxLength={60} disabled={!config.recipientInfo.enabled} onInput={event => { const label = event.currentTarget.value; setConfig(current => ({ ...current, recipientInfo: { ...current.recipientInfo, label } })); }} />
        <s-checkbox label="Require the recipient name" checked={config.recipientInfo.required} disabled={!config.recipientInfo.enabled} onChange={event => { const required = event.currentTarget.checked; setConfig(current => ({ ...current, recipientInfo: { ...current.recipientInfo, required } })); }} />
      </s-stack>
    </s-section>

    <s-section heading="Widget behaviour">
      <s-checkbox label="Remember selections in this browser if the customer closes the builder" checked={config.widgetBehavior.rememberSelections} onChange={event => { const rememberSelections = event.currentTarget.checked; setConfig(current => ({ ...current, widgetBehavior: { rememberSelections } })); }} />
      <s-paragraph>When disabled, Giftora clears the saved browser draft and starts a fresh builder next time.</s-paragraph>
    </s-section>

    <s-section heading="How your widget looks on the storefront">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <s-paragraph>Live preview of your launch button and builder modal.</s-paragraph>
        <div style={{ display: "flex", gap: 6 }}>
          <s-button variant={previewViewport === "desktop" ? "primary" : "secondary"} onClick={() => setPreviewViewport("desktop")}>Desktop</s-button>
          <s-button variant={previewViewport === "mobile" ? "primary" : "secondary"} onClick={() => setPreviewViewport("mobile")}>Mobile</s-button>
        </div>
      </div>
      <div style={{ maxWidth: previewViewport === "mobile" ? 360 : "100%", margin: "0 auto", padding: 20, borderRadius: 16, border: "1px solid #E6DDEA", background: "#FAF8F6", display: "grid", gap: 16 }}>
        <div style={{ padding: 16, borderRadius: 14, background: "#fff", border: "1px solid #E6DDEA", textAlign: "center" }}>
          <button type="button" style={{ padding: "12px 24px", border: 0, borderRadius: 999, background: config.accentColor || "#5A2161", color: "#fff", fontWeight: 600, fontSize: 14 }}>
            {config.launchLabel || "Create Your Box"}
          </button>
          {config.storefrontDescription && <p style={{ margin: "8px 0 0", fontSize: 12, color: "#6E5673" }}>{config.storefrontDescription}</p>}
        </div>
        <div style={{ padding: 18, borderRadius: 16, background: "#FDFBF9", border: "1px solid #E6DDEA" }}>
          <h3 style={{ margin: "0 0 6px", fontFamily: "Georgia, serif", color: "#2D1034" }}>{config.widgetHeading || "Create Your Gift Box"}</h3>
          <p style={{ margin: "0 0 12px", fontSize: 12, color: "#6E5673" }}>{config.widgetDescription}</p>
          <button type="button" style={{ padding: "10px 20px", border: 0, borderRadius: 10, background: config.accentColor || "#5A2161", color: "#fff", fontWeight: 600, fontSize: 13 }}>
            {config.buttonLabel || "Add gift to cart"}
          </button>
        </div>
      </div>
    </s-section>

    <s-section heading="Install the storefront builder">
      <s-paragraph>Settings sync to the app installation. Open the Shopify Theme Editor to place or manage the Gift Builder app block.</s-paragraph>
      <div style={{ margin: "10px 0 12px" }}>
        <a href={themeEditorUrl} target="_top" rel="noreferrer"><s-button variant="secondary">Open Theme Editor</s-button></a>
      </div>
      <s-ordered-list>
        <s-list-item>For an inline builder, open the theme editor, choose a page template, then add Apps → Gift Builder to a section that accepts app blocks.</s-list-item>
        <s-list-item>For a floating button, open Theme settings → App embeds, enable Floating Gift Builder, choose its position, then save.</s-list-item>
        <s-list-item>Publish the Gift Box product to the Online Store so Shopify can add its variant to cart.</s-list-item>
      </s-ordered-list>
      <s-link href={data.themeEditorUrl} target="_top">Open Shopify Theme Editor</s-link>
      {fetcher.data?.ok && fetcher.data.syncedAt && <s-paragraph>Last settings sync: {new Date(fetcher.data.syncedAt).toLocaleString()}.</s-paragraph>}
    </s-section>

    {fetcher.data && <s-banner tone={fetcher.data.ok ? "success" : "critical"}>{fetcher.data.message}</s-banner>}
    <s-button variant="primary" disabled={busy || !isSectionValid(config, "general")} loading={busy} onClick={submit}>Save settings</s-button>
  </s-page>;
}
