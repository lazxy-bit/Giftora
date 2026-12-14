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

  return <s-page heading="Giftora dashboard" inlineSize="large">
    <div className="giftora-dashboard">
      <section className="giftora-dashboard-hero">
        <div className="giftora-dashboard-hero-copy">
          <p className="giftora-dashboard-overline">Your gifting studio</p>
          <h1>Make every order <em>a memorable gift.</em></h1>
          <p className="giftora-dashboard-intro">Create a thoughtful gifting experience for {data.shopLabel}, from the first pick to the final ribbon.</p>
          <div className="giftora-dashboard-actions">
            <Link to={nextSetupStep.href}><s-button variant="primary">{completeCount === 4 ? "Review setup" : "Continue setup"}</s-button></Link>
            <a href={data.ordersUrl} target="_top" rel="noreferrer"><s-button variant="secondary">Open Shopify Orders</s-button></a>
          </div>
        </div>
        <div className="giftora-gift-art" aria-hidden="true"><span className="giftora-gift-spark giftora-gift-spark-one">✦</span><span className="giftora-gift-spark giftora-gift-spark-two">✧</span><div className="giftora-gift-box"><i></i><b></b></div><span className="giftora-gift-tag">with love</span></div>
      </section>

      <section className="giftora-dashboard-section" aria-labelledby="giftora-overview-title">
        <div className="giftora-dashboard-section-heading"><div><p className="giftora-dashboard-overline">At a glance</p><h2 id="giftora-overview-title">Store overview</h2></div><span className="giftora-live-indicator">Live store data</span></div>
        <div className="giftora-dashboard-stats">
          <div className="giftora-dashboard-stat giftora-dashboard-stat-activation">
            <p className="giftora-dashboard-stat-label">Storefront activation</p>
            <s-badge tone={data.config.enabled && data.syncedAt ? "success" : "warning"}>{data.config.enabled && data.syncedAt ? "Enabled and synced" : data.config.enabled ? "Enabled · sync pending" : "Disabled"}</s-badge>
            <p className="giftora-dashboard-stat-note">{data.syncedAt ? `Last synced ${new Date(data.syncedAt).toLocaleString()}` : "Save your settings to publish them to the storefront."}</p>
          </div>
          <div className="giftora-dashboard-stat">
            <p className="giftora-dashboard-stat-label">Setup progress</p>
            <p className="giftora-dashboard-stat-value">{completeCount}<span>/ 4 steps</span></p>
            <div className="giftora-progress-track" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={4} aria-valuenow={completeCount}><span style={{ width: `${completeCount * 25}%` }} /></div>
            <p className="giftora-dashboard-stat-note">Complete your setup checklist to prepare your builder.</p>
          </div>
          <div className="giftora-dashboard-stat">
            <p className="giftora-dashboard-stat-label">Active gift boxes</p>
            <p className="giftora-dashboard-stat-value">{data.activeBoxCount}<span>sizes</span></p>
            <p className="giftora-dashboard-stat-note">Available from your saved configuration.</p>
          </div>
          <div className="giftora-dashboard-stat">
            <p className="giftora-dashboard-stat-label">Current subscription</p>
            <s-badge tone={data.planStatus.plan === "unknown" ? "warning" : "success"}>{data.planStatus.plan === "unknown" ? "Plan unverified" : `${data.planStatus.plan[0].toUpperCase()}${data.planStatus.plan.slice(1)}`}</s-badge>
            <p className="giftora-dashboard-stat-note">{data.planStatus.configured ? data.planStatus.plan === "unknown" ? "Check the plan connection in Plans & Pricing." : "Subscription status verified with Shopify." : "Shopify App Pricing is not connected in this deployment."}</p>
            <Link to="/app/plans">Manage plan</Link>
          </div>
        </div>
      </section>

      <section className="giftora-dashboard-section giftora-dashboard-checklist" aria-labelledby="giftora-checklist-title">
        <div className="giftora-dashboard-section-heading"><div><p className="giftora-dashboard-overline">Make it yours</p><h2 id="giftora-checklist-title">Your setup checklist</h2></div><span className="giftora-checklist-count">{completeCount} of 4 complete</span></div>
        <div className="giftora-checklist-rows">
          {setupRoutes.map((step, index) => <div key={step.id} className={`giftora-checklist-row${data.checks[step.id] ? " is-complete" : ""}`}>
            <span aria-hidden="true" className="giftora-checklist-number">{data.checks[step.id] ? "✓" : String(index + 1).padStart(2, "0")}</span>
            <div className="giftora-checklist-copy"><strong>{step.label}</strong><span>{data.checks[step.id] ? "Ready to go" : "A quick step to personalize your gift builder"}</span></div>
            <Link to={step.href}><s-button variant="secondary">{data.checks[step.id] ? "Review" : "Set up"}</s-button></Link>
          </div>)}
        </div>
      </section>

      <section className="giftora-dashboard-quick-actions" aria-label="Quick actions">
        <span>Keep shaping your gifting experience</span>
        <div><Link to="/app/box-sizes">Manage gift boxes</Link><Link to="/app/storefront">Open Design Studio</Link><Link to="/app/general">Edit settings</Link></div>
      </section>
    </div>
  </s-page>;
}
