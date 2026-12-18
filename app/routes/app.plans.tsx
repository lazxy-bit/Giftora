import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { getPlanStatus, setDemoPlan, type GiftoraPlan } from "../lib/plan-access.server";
import { graphql } from "../lib/graphql.server";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  const isProd = process.env.NODE_ENV === "production";
  return { status: await getPlanStatus(admin, session.shop), isProd };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  const status = await getPlanStatus(admin, session.shop);
  if (!status.configured && process.env.NODE_ENV !== "production") {
    const formData = await request.formData();
    const target = formData.get("plan");
    if (target === "free" || target === "growth" || target === "pro") {
      setDemoPlan(session.shop, target);
      try {
        const shopRes = await graphql(admin, `#graphql query GiftoraShopBadge { shop { id metafield(namespace: "giftora", key: "studio_config") { value } } }`);
        const current = JSON.parse(shopRes?.shop?.metafield?.value || "{}");
        current.showPoweredByBadge = target !== "pro";
        await graphql(admin, `#graphql mutation GiftoraSetBadge($metafields: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $metafields) { userErrors { message } } }`, {
          metafields: [{ ownerId: shopRes.shop.id, namespace: "giftora", key: "studio_config", type: "json", value: JSON.stringify(current) }],
        });
      } catch { /* Non-fatal in local dev */ }
    }
  }
  return { ok: true };
}

export default function PlansPage() {
  const { status, isProd } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const activePlan: "free" | "growth" | "pro" = status.plan === "unknown" ? "free" : status.plan;
  const pendingPlan = status.pendingPlan || null;
  const planLabel = activePlan === "free" ? "Free" : activePlan === "growth" ? "Growth" : "Pro";

  function handlePlanChange(targetPlan: GiftoraPlan) {
    if (status.planSelectionUrl && (status.configured || isProd)) {
      window.open(status.planSelectionUrl, "_top");
      return;
    }
    if (!isProd) {
      fetcher.submit({ plan: targetPlan }, { method: "post" });
    }
  }

  const plans = [
    {
      id: "free" as const,
      name: "Free",
      price: "$0",
      tagline: "Start offering gift boxes",
      features: [
        "3 boxes with fixed box prices",
        "Fixed price mode only",
        "Up to 10 eligible products per box",
        "Everyday occasion only & 3 colour palettes",
        "\"Powered by Giftora\" badge shown",
      ],
    },
    {
      id: "growth" as const,
      name: "Growth",
      price: "$49",
      recommended: true,
      tagline: "Grow gifting revenue",
      features: [
        "Up to 10 boxes, editable names & prices",
        "Fixed price or box + product prices",
        "Up to 100 eligible products per box",
        "Up to 5 occasions & 8 colour palettes",
        "Editable widget text & accent colour",
      ],
    },
    {
      id: "pro" as const,
      name: "Pro",
      price: "$99",
      tagline: "Scale without limits",
      features: [
        "Everything in Growth",
        "Unlimited boxes & eligible products",
        "Unlimited occasions & all colour palettes",
        "\"Powered by Giftora\" badge removed",
        "Priority support",
      ],
    },
  ];

  const tierOrder = { free: 0, growth: 1, pro: 2 };

  return (
    <s-page heading="Choose your Giftora plan">
      <s-section heading="Current plan">
        <s-banner tone="success">
          ✓ Active Plan: {planLabel}
          {status.billingPeriod ? ` · ${status.billingPeriod.toLowerCase()}` : ""}
          {!status.configured && !isProd ? " (Local Dev/Demo mode)" : ""}
        </s-banner>
      </s-section>

      <s-section heading="Plans">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
          {plans.map((p) => {
            const isCurrent = activePlan === p.id;
            const isDowngrade = tierOrder[p.id] < tierOrder[activePlan];
            return (
              <article
                key={p.id}
                className="giftora-plan-card"
                style={{
                  border: isCurrent ? "2px solid #D4AF37" : "1px solid #E6DDEA",
                  borderRadius: 16,
                  padding: 20,
                  background: "#FCFAFC",
                  color: "#29252D",
                  boxShadow: isCurrent ? "0 10px 28px rgba(212, 175, 55, 0.16)" : "0 6px 22px #39233f0b",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <h3 style={{ margin: 0, font: "500 22px Georgia, serif", color: "#2D1034" }}>{p.name}</h3>
                    {p.recommended && <s-badge tone="info">Recommended</s-badge>}
                  </div>
                  <p style={{ margin: "6px 0 4px", fontSize: 22, fontWeight: 700, color: "#3D1546" }}>
                    {p.price} <span style={{ fontSize: 13, fontWeight: 400, color: "#6E5673" }}>/ month</span>
                  </p>
                  <p style={{ margin: "0 0 14px", fontSize: 13, color: "#6E5673" }}>{p.tagline}</p>
                  <ul style={{ margin: "0 0 16px", paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
                    {p.features.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  {isDowngrade && (
                    <p style={{ margin: "0 0 8px", fontSize: 11, color: "#8A5A00" }}>
                      ⚠ Extra boxes and products are hidden, not deleted.
                    </p>
                  )}
                  {isCurrent ? (
                    <s-button variant="secondary" disabled>Current plan</s-button>
                  ) : isDowngrade ? (
                    <s-button variant="secondary" disabled={fetcher.state !== "idle"} onClick={() => handlePlanChange(p.id)}>
                      Downgrade
                    </s-button>
                  ) : (
                    <s-button variant="primary" disabled={fetcher.state !== "idle"} onClick={() => handlePlanChange(p.id)}>
                      Upgrade
                    </s-button>
                  )}
                  {pendingPlan === p.id && (
                    <div style={{ marginTop: 8 }}>
                      <s-badge tone="warning">Scheduled for next billing cycle</s-badge>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </s-section>

      <s-section heading="Frequently asked questions">
        <div style={{ display: "grid", gap: 12 }}>
          <div>
            <strong>How does cancelling work?</strong>
            <p style={{ margin: "4px 0 0", color: "#6E5673", fontSize: 13 }}>
              You can cancel or change your plan anytime from Shopify&apos;s plan page. Your current plan stays active until the end of the billing cycle.
            </p>
          </div>
          <div>
            <strong>What happens after a downgrade?</strong>
            <p style={{ margin: "4px 0 0", color: "#6E5673", fontSize: 13 }}>
              Extra boxes, eligible products, locked templates, and custom widget text or colours are hidden—never deleted. Upgrading again restores everything.
            </p>
          </div>
        </div>
      </s-section>
    </s-page>
  );
}
