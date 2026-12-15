import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { getPlanStatus, setDemoPlan, type GiftoraPlan } from "../lib/plan-access.server";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  return { status: await getPlanStatus(admin, session.shop) };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  const status = await getPlanStatus(admin, session.shop);
  if (!status.configured) {
    const formData = await request.formData();
    const target = formData.get("plan");
    if (target === "free" || target === "growth" || target === "pro") {
      setDemoPlan(session.shop, target);
    }
  }
  return { ok: true };
}

export default function PlansPage() {
  const { status } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const activePlan: "free" | "growth" | "pro" = status.plan === "unknown" ? "free" : status.plan;
  const pendingPlan = status.pendingPlan || null;
  const planLabel = activePlan === "free" ? "Free" : activePlan === "growth" ? "Growth" : "Pro";

  function handlePlanChange(targetPlan: GiftoraPlan) {
    if (status.configured && status.planSelectionUrl) {
      window.open(status.planSelectionUrl, "_top");
      return;
    }
    fetcher.submit({ plan: targetPlan }, { method: "post" });
  }

  return <s-page heading="Plans & Pricing">
    <s-section heading="Your Giftora plan">
      <s-banner tone="success">✓ Active Plan: {planLabel}{status.billingPeriod ? ` · ${status.billingPeriod.toLowerCase()}` : ""}{!status.configured ? " (Local Dev/Demo mode)" : ""}</s-banner>
      {status.planSelectionUrl && status.configured && (
        <p><a href={status.planSelectionUrl} target="_top" rel="noreferrer">View or change plans in Shopify</a>. Shopify hosts plan selection and charge approval.</p>
      )}
      {!status.configured && (
        <p style={{ marginTop: 8, fontSize: 13, color: "#6E5673" }}>Shopify App Pricing is not configured in this local environment. Use the buttons below to test switching between Free, Growth, and Pro.</p>
      )}
    </s-section>

    <s-section heading="Available Giftora features">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 16 }}>
        <article className="giftora-plan-card" style={cardStyle}>
          <h3 style={titleStyle}>Free <span style={priceStyle}>$0/month</span></h3>
          <p>Three box sizes with preset capacities and prices, eligible product selection, and the Classic, Minimal, and Birthday themes.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 12 }}>
            {activePlan === "free" ? (
              <s-badge tone="success">✓ Active Plan</s-badge>
            ) : (
              <s-button variant="secondary" disabled={fetcher.state !== "idle"} onClick={() => handlePlanChange("free")}>Downgrade to Free</s-button>
            )}
            {pendingPlan === "free" && <s-badge tone="warning">Scheduled for next billing cycle</s-badge>}
          </div>
        </article>

        <article className="giftora-plan-card" style={cardStyle}>
          <h3 style={titleStyle}>Growth <span style={priceStyle}>$49/month</span></h3>
          <p>Up to 20 box sizes, editable box prices and capacities, all 10 existing themes, and the full Design Studio controls.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 12 }}>
            {activePlan === "growth" ? (
              <s-badge tone="success">✓ Active Plan</s-badge>
            ) : activePlan === "free" ? (
              <s-button variant="primary" disabled={fetcher.state !== "idle"} onClick={() => handlePlanChange("growth")}>Upgrade to Growth</s-button>
            ) : (
              <s-button variant="secondary" disabled={fetcher.state !== "idle"} onClick={() => handlePlanChange("growth")}>Downgrade to Growth</s-button>
            )}
            {pendingPlan === "growth" && <s-badge tone="warning">Scheduled for next billing cycle</s-badge>}
          </div>
        </article>

        <article className="giftora-plan-card" style={cardStyle}>
          <h3 style={titleStyle}>Pro <span style={priceStyle}>$99/month</span></h3>
          <p>Up to 20 box sizes, custom font upload, branding-removal setting, and all 10 Design Studio themes.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 12 }}>
            {activePlan === "pro" ? (
              <s-badge tone="success">✓ Active Plan</s-badge>
            ) : (
              <s-button variant="primary" disabled={fetcher.state !== "idle"} onClick={() => handlePlanChange("pro")}>Upgrade to Pro</s-button>
            )}
            {pendingPlan === "pro" && <s-badge tone="warning">Scheduled for next billing cycle</s-badge>}
          </div>
        </article>
      </div>
    </s-section>

    {!status.configured && <s-section heading="Connect Shopify App Pricing">
      <s-paragraph>First publish the plans in the Partner Dashboard using Shopify App Pricing. Then configure a Partner API client with Manage apps access and add these server-side environment variables:</s-paragraph>
      <ul>
        <li><code>SHOPIFY_PARTNER_ORG_ID</code>, <code>SHOPIFY_PARTNER_API_ACCESS_TOKEN</code>, and <code>SHOPIFY_APP_GID</code></li>
        <li><code>SHOPIFY_APP_HANDLE</code>, <code>SHOPIFY_GROWTH_PLAN_HANDLE</code>, and <code>SHOPIFY_PRO_PLAN_HANDLE</code></li>
      </ul>
      <s-paragraph>Plan handles must match the published Shopify plan handles.</s-paragraph>
    </s-section>}
  </s-page>;
}

const cardStyle = { border: "1px solid #e6ddea", borderRadius: 16, padding: 20, background: "#FCFAFC", color: "#29252D", boxShadow: "0 6px 22px #39233f0b" };
const titleStyle = { display: "flex", flexWrap: "wrap" as const, justifyContent: "space-between", gap: 10, font: "500 22px Georgia,serif", marginTop: 0 };
const priceStyle = { font: "500 15px system-ui,sans-serif", color: "#684477" };
