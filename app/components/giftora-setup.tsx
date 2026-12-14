import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { parseConfig, type GiftoraConfig } from "../lib/config";

export type SetupSection = "general" | "boxes" | "products" | "storefront";

const pages: { id: SetupSection; path: string; label: string }[] = [
  { id: "general", path: "/app/general", label: "General Settings" },
  { id: "boxes", path: "/app/box-sizes", label: "Box Sizes" },
  { id: "products", path: "/app/products", label: "Products & Restrictions" },
  { id: "storefront", path: "/app/storefront", label: "Storefront & Publish" },
];

const sectionKeys: Record<SetupSection, (keyof GiftoraConfig)[]> = {
  general: ["enabled", "giftBoxTitle", "storefrontDescription", "widgetHeading", "widgetDescription", "launchLabel", "buttonLabel", "cardMessage", "recipientInfo", "widgetBehavior"],
  boxes: ["boxes", "giftBoxProductId"],
  products: ["eligibleProducts"],
  storefront: ["designs", "accentColor", "studio"],
};

export function draftKey(shop: string) { return `giftora:setup-draft:v1:${shop}`; }

export function firstInvalidPrerequisite(config: GiftoraConfig, section: SetupSection) {
  const index = pages.findIndex(page => page.id === section);
  return pages.slice(0, index).find(page => !isSectionValid(config, page.id))?.id || null;
}

export function setupPath(section: SetupSection) {
  return pages.find(page => page.id === section)?.path || "/app/general";
}

export function mergeSavedSection(draft: GiftoraConfig, saved: GiftoraConfig, section: SetupSection) {
  const merged = { ...draft };
  for (const key of sectionKeys[section]) Object.assign(merged, { [key]: saved[key] });
  return merged;
}

export function useConfigDraft(shop: string, initial: GiftoraConfig) {
  const [config, setConfig] = useState(initial);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftKey(shop));
      if (raw) setConfig(parseConfig(JSON.parse(raw)));
    } catch { /* Keep the server-saved settings if a browser draft is invalid. */ }
    setLoaded(true);
  }, [shop]);
  useEffect(() => {
    if (loaded) {
      try { sessionStorage.setItem(draftKey(shop), JSON.stringify(config)); } catch { /* The page remains editable if storage is unavailable. */ }
    }
  }, [config, loaded, shop]);
  return { config, setConfig, loaded };
}

export function GiftoraSetupFrame({
  section,
  config,
  syncedAt,
  canContinue,
  dirty,
  children,
}: {
  section: SetupSection;
  config: GiftoraConfig;
  syncedAt: string | null;
  canContinue: boolean;
  dirty: boolean;
  children: ReactNode;
}) {
  const location = useLocation();
  const search = location.search;
  const index = pages.findIndex(page => page.id === section);
  const previous = pages[index - 1];
  const next = pages[index + 1];

  return <s-page heading="Giftora setup">
    <s-section heading="Gift Box Builder setup">
      <s-paragraph>Configure, save and publish your gift builder in four steps. Each page saves independently; unfinished edits stay in this browser while you move between pages.</s-paragraph>
      <nav aria-label="Giftora setup progress" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 8, margin: "12px 0" }}>
        {pages.map((page, pageIndex) => {
          const current = page.id === section;
          const complete = page.id !== section && isSectionValid(config, page.id);
          const accessible = pages.slice(0, pageIndex).every(prior => isSectionValid(config, prior.id)) && (pageIndex <= index || !dirty);
          const linkStyle = { display: "block", padding: "12px 14px", border: `1px solid ${current ? config.accentColor : "#e6ddea"}`, borderRadius: 10, color: "inherit", textDecoration: "none", background: current ? `${config.accentColor}12` : "transparent" } as const;
          return accessible ? <Link key={page.id} to={`${page.path}${search}`} aria-current={current ? "step" : undefined} style={linkStyle}>
            <strong>{pageIndex + 1}. {page.label}</strong>
            <div style={{ fontSize: 12, opacity: 0.75 }}>{current ? "Current step" : complete ? "Complete" : pageIndex < index ? "Needs attention" : "Not complete"}</div>
          </Link> : <div key={page.id} aria-disabled="true" style={{ ...linkStyle, opacity: 0.5, cursor: "not-allowed" }}>
            <strong>{pageIndex + 1}. {page.label}</strong>
            <div style={{ fontSize: 12, opacity: 0.75 }}>Complete earlier steps to unlock</div>
          </div>;
        })}
      </nav>
      {dirty && <s-banner tone="info">You have unsaved edits. They are kept in this browser while you navigate; save this page to sync its settings to the storefront.</s-banner>}
      {!syncedAt && <s-banner tone="info">Storefront settings have not synced yet. Save a page to sync the current configuration.</s-banner>}
      {config.enabled ? <s-banner tone="success">Gift Box Builder is enabled.</s-banner> : <s-banner tone="warning">Gift Box Builder is disabled for shoppers.</s-banner>}
    </s-section>
    {children}
    <s-section>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
        {previous ? <Link to={`${previous.path}${search}`}><s-button variant="secondary">Previous: {previous.label}</s-button></Link> : <span />}
        {next ? <Link to={`${next.path}${search}`} aria-disabled={!canContinue} tabIndex={canContinue ? 0 : -1} onClick={event => { if (!canContinue) event.preventDefault(); }} style={{ pointerEvents: canContinue ? "auto" : "none", opacity: canContinue ? 1 : 0.5 }}><s-button variant="primary" disabled={!canContinue}>Continue to {next.label}</s-button></Link> : <span />}
      </div>
    </s-section>
  </s-page>;
}

export function sectionIsDirty(current: GiftoraConfig, initial: GiftoraConfig, section: SetupSection) {
  return sectionKeys[section].some(key => JSON.stringify(current[key]) !== JSON.stringify(initial[key]));
}

export function isSectionValid(config: GiftoraConfig, section: SetupSection) {
  if (section === "general") return Boolean(config.giftBoxTitle.trim() && config.widgetHeading.trim() && config.buttonLabel.trim() && config.storefrontDescription.trim() && config.recipientInfo.label.trim() && (!config.recipientInfo.required || config.recipientInfo.enabled));
  if (section === "boxes") return config.boxes.some(box => box.active) && config.boxes.every(box => box.name.trim() && Number.isInteger(box.capacity) && box.capacity >= 1 && box.price >= 0 && (!box.active || /^[1-9]\d{0,19}$/.test(box.variantId)));
  if (section === "products") return config.eligibleProducts.length > 0 && config.boxes.filter(box => box.active).every(box => config.eligibleProducts.filter(product => product.allowedBoxKeys.includes(box.key)).reduce((capacity, product) => capacity + Math.min(product.maxQuantity, box.capacity), 0) >= box.capacity);
  return Boolean(config.designs.length && config.accentColor);
}
