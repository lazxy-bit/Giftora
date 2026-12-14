import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { getSettings } from "../lib/settings.server";
import { getPlanStatus } from "../lib/plan-access.server";
import { authenticate } from "../shopify.server";

const setupRoutes = [
  { id: "general", label: "Store details", href: "/app/general" },
  { id: "boxes", label: "Gift box sizes", href: "/app/box-sizes" },
  { id: "products", label: "Eligible products", href: "/app/products" },
  { id: "storefront", label: "Storefront design", href: "/app/storefront" },
] as const;

export async function loader({ request }: LoaderFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  const settings = await getSettings(session.shop);
  const planStatus = await getPlanStatus(admin, session.shop);
  const { config } = settings;
  const activeBoxes = config.boxes.filter(box => box.active);
  const checks = {
    general: Boolean(config.giftBoxTitle.trim() && config.widgetHeading.trim() && config.buttonLabel.trim() && config.storefrontDescription.trim()),
    boxes: activeBoxes.length > 0 && activeBoxes.every(box => /^[1-9]\d{0,19}$/.test(box.variantId)),
    products: config.eligibleProducts.length > 0 && activeBoxes.every(box => config.eligibleProducts
      .filter(product => product.allowedBoxKeys.includes(box.key))
      .reduce((total, product) => total + Math.min(product.maxQuantity, box.capacity), 0) >= box.capacity),
    storefront: config.designs.length > 0 && Boolean(settings.syncedAt),
  };
  const shopLabel = session.shop.replace(/\.myshopify\.com$/i, "").replace(/[-_]+/g, " ");
  const storeSlug = session.shop.replace(/\.myshopify\.com$/i, "");
  return {
    shopLabel,
    config,
    checks,
    planStatus,
    syncedAt: settings.syncedAt,
    activeBoxCount: activeBoxes.length,
    ordersUrl: `https://admin.shopify.com/store/${storeSlug}/orders`,
  };
}

export default function Dashboard() {
  const data = useLoaderData<typeof loader>();
  const completeCount = Object.values(data.checks).filter(Boolean).length;
  const nextSetupStep = setupRoutes.find(step => !data.checks[step.id]) || setupRoutes[setupRoutes.length - 1];

  return <s-page heading="Giftora dashboard">
    <s-section>
      <div className="giftora-dashboard-hero" style={{ padding: "24px clamp(20px, 4vw, 40px)", borderRadius: 18, background: "#F1EAF5", border: "1px solid #e6ddea" }}>
        <p style={{ margin: "0 0 8px", color: "#684477", fontSize: 13, letterSpacing: ".12em", textTransform: "uppercase" }}>A thoughtful way to give</p>
        <h1 style={{ margin: "0 0 10px", color: "#48264F", font: "500 clamp(28px, 4vw, 40px)/1.15 Georgia, serif" }}>Welcome to Giftora</h1>
        <p style={{ margin: 0, color: "#766D7B" }}>Your gifting experience for {data.shopLabel}.</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 20 }}>
          <Link to={nextSetupStep.href}><s-button variant="primary">{completeCount === 4 ? "Review setup" : "Continue setup"}</s-button></Link>
          <a href={data.ordersUrl} target="_top" rel="noreferrer"><s-button variant="secondary">Open Shopify Orders</s-button></a>
        </div>
      </div>
    </s-section>

    <s-section heading="App status">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
        <div className="giftora-dashboard-stat" style={cardStyle}>
          <p style={eyebrowStyle}>Storefront activation</p>
          <s-badge tone={data.config.enabled && data.syncedAt ? "success" : "warning"}>{data.config.enabled && data.syncedAt ? "Enabled and synced" : data.config.enabled ? "Enabled · sync pending" : "Disabled"}</s-badge>
          <p style={mutedStyle}>{data.syncedAt ? `Last synced ${new Date(data.syncedAt).toLocaleString()}` : "Save your settings to publish them to the storefront."}</p>
        </div>
        <div className="giftora-dashboard-stat" style={cardStyle}>
          <p style={eyebrowStyle}>Setup progress</p>
          <p style={{ margin: "4px 0", color: "#48264F", font: "500 28px Georgia, serif" }}>{completeCount} <span style={{ color: "#827783", font: "14px system-ui" }}>/ 4 steps</span></p>
          <p style={mutedStyle}>Complete the existing setup checklist to prepare your builder.</p>
        </div>
        <div className="giftora-dashboard-stat" style={cardStyle}>
          <p style={eyebrowStyle}>Active gift boxes</p>
          <p style={{ margin: "4px 0", color: "#48264F", font: "500 28px Georgia, serif" }}>{data.activeBoxCount}</p>
          <p style={mutedStyle}>Active sizes from your saved configuration.</p>
        </div>
        <div className="giftora-dashboard-stat" style={cardStyle}>
          <p style={eyebrowStyle}>Current subscription</p>
          <s-badge tone={data.planStatus.plan === "unknown" ? "warning" : "success"}>{data.planStatus.plan === "unknown" ? "Plan unverified" : `${data.planStatus.plan[0].toUpperCase()}${data.planStatus.plan.slice(1)}`}</s-badge>
          <p style={mutedStyle}>{data.planStatus.configured ? data.planStatus.plan === "unknown" ? "Check the plan connection in Plans & Pricing." : "Subscription status verified with Shopify." : "Shopify App Pricing is not connected in this deployment."}</p>
          <Link to="/app/plans">Manage plan</Link>
        </div>
      </div>
    </s-section>

    <s-section heading="Setup checklist">
      <div style={{ display: "grid", gap: 8 }}>
        {setupRoutes.map((step, index) => <div key={step.id} style={{ ...cardStyle, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span aria-hidden="true" style={{ display: "grid", placeItems: "center", width: 30, height: 30, borderRadius: "50%", background: data.checks[step.id] ? "#e6f1e9" : "#f1eaf5", color: data.checks[step.id] ? "#356347" : "#684477", fontSize: 13, fontWeight: 650 }}>{data.checks[step.id] ? "✓" : index + 1}</span>
            <div><strong style={{ color: "#29252D" }}>{step.label}</strong><div style={mutedStyle}>{data.checks[step.id] ? "Complete" : "Needs attention"}</div></div>
          </div>
          <Link to={step.href}><s-button variant="secondary">{data.checks[step.id] ? "Review" : "Set up"}</s-button></Link>
        </div>)}
      </div>
    </s-section>

    <s-section heading="Quick actions">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <Link to="/app/box-sizes"><s-button variant="secondary">Manage gift boxes</s-button></Link>
        <Link to="/app/storefront"><s-button variant="secondary">Open Design Studio</s-button></Link>
        <Link to="/app/general"><s-button variant="secondary">Edit settings</s-button></Link>
      </div>
    </s-section>
  </s-page>;
}

const cardStyle = { padding: 16, border: "1px solid #e6ddea", borderRadius: 14, background: "#FCFAFC", boxShadow: "0 4px 18px #39233f0d" } as const;
const eyebrowStyle = { margin: "0 0 10px", color: "#684477", fontSize: 12, letterSpacing: ".08em", textTransform: "uppercase" } as const;
const mutedStyle = { margin: "8px 0 0", color: "#766D7B", fontSize: 13, lineHeight: 1.45 } as const;
