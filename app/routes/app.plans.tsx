import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { getPlanStatus } from "../lib/plan-access.server";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  return { status: await getPlanStatus(admin, session.shop) };
}

export default function PlansPage() {
  const { status } = useLoaderData<typeof loader>();
  const verifiedPlan = status.configured ? status.plan : "unknown";

  return <s-page heading="Plans & Pricing">
    <s-section heading="Your Giftora plan">
      {!status.configured ? <s-banner tone="warning">Plan verification is not connected. Giftora will not show a paid plan as active until Shopify App Pricing is configured.</s-banner>
        : status.plan === "unknown" ? <s-banner tone="critical">{status.setupMessage}</s-banner>
          : <s-banner tone="success">Current plan: {status.plan === "free" ? "Free" : status.plan === "growth" ? "Growth" : "Pro"}{status.billingPeriod ? ` · ${status.billingPeriod.toLowerCase()}` : ""}. Status is verified through Shopify's Partner API.</s-banner>}
      {status.planSelectionUrl ? <p><a href={status.planSelectionUrl} target="_top" rel="noreferrer">View or change plans in Shopify</a>. Shopify hosts plan selection and charge approval; Giftora does not change your subscription from this page.</p> : <p>Shopify App Pricing must be enabled and plans published in the Partner Dashboard before merchants can select or change a plan.</p>}
    </s-section>

    <s-section heading="Available Giftora features">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 16 }}>
        <article className="giftora-plan-card" style={cardStyle}>
          <h3 style={titleStyle}>Free <span style={priceStyle}>$0/month</span></h3>
          <p>Three box sizes with preset capacities and prices, eligible product selection, and the Classic, Minimal, and Birthday themes.</p>
          <p><s-badge tone={verifiedPlan === "free" ? "success" : "neutral"}>{verifiedPlan === "free" ? "Current plan" : "Free plan"}</s-badge></p>
        </article>

        <article className="giftora-plan-card" style={cardStyle}>
          <h3 style={titleStyle}>Growth <span style={priceStyle}>Proposed $49/month</span></h3>
          <p>Features already supported by Giftora: up to 20 box sizes, editable box prices and capacities, all 10 existing themes, and the available Design Studio controls.</p>
          <p>Savings badges, paid add-ons, and a second pricing mode are not implemented and are not included here.</p>
          {status.planSelectionUrl && status.configured ? <a href={status.planSelectionUrl} target="_top" rel="noreferrer">See Shopify's published plan options</a> : <s-badge tone="warning">Not available until published in Shopify</s-badge>}
        </article>

        <article className="giftora-plan-card" style={cardStyle}>
          <h3 style={titleStyle}>Pro <span style={priceStyle}>Proposed $99/month</span></h3>
          <p>Pro-only features from the proposal are not available yet. Giftora currently supports up to 20 box sizes, no custom font upload, and no branding-removal setting.</p>
          <s-badge tone="warning">Not offered</s-badge>
        </article>
      </div>
    </s-section>

    {!status.configured && <s-section heading="Connect Shopify App Pricing">
      <s-paragraph>First publish the plans in the Partner Dashboard using Shopify App Pricing. Then configure a Partner API client with Manage apps access and add these server-side environment variables:</s-paragraph>
      <ul>
        <li><code>SHOPIFY_PARTNER_ORG_ID</code>, <code>SHOPIFY_PARTNER_API_ACCESS_TOKEN</code>, and <code>SHOPIFY_APP_GID</code></li>
        <li><code>SHOPIFY_APP_HANDLE</code>, <code>SHOPIFY_GROWTH_PLAN_HANDLE</code>, and <code>SHOPIFY_PRO_PLAN_HANDLE</code></li>
      </ul>
      <s-paragraph>Plan handles must match the published Shopify plan handles. Until these values are present and verified, the dashboard leaves paid-plan access unconfirmed.</s-paragraph>
    </s-section>}
  </s-page>;
}

const cardStyle = { border: "1px solid #e6ddea", borderRadius: 16, padding: 20, background: "#FCFAFC", color: "#29252D", boxShadow: "0 6px 22px #39233f0b" };
const titleStyle = { display: "flex", flexWrap: "wrap" as const, justifyContent: "space-between", gap: 10, font: "500 22px Georgia,serif", marginTop: 0 };
const priceStyle = { font: "500 15px system-ui,sans-serif", color: "#684477" };
