import { graphql, type Admin } from "./graphql.server";
import type { GiftoraConfig } from "./config";

export type GiftoraPlan = "free" | "growth" | "pro" | "unknown";
export type PlanStatus = {
  configured: boolean;
  plan: GiftoraPlan;
  pendingPlan?: GiftoraPlan | null;
  handle: string | null;
  billingPeriod: string | null;
  planSelectionUrl: string | null;
  setupMessage: string | null;
};

type SubscriptionCache = { expiresAt: number; status: PlanStatus };
const cache = new Map<string, SubscriptionCache>();
const demoPlanOverrides = new Map<string, GiftoraPlan>();
const cacheMs = 60_000;

export function setDemoPlan(shop: string, plan: GiftoraPlan) {
  demoPlanOverrides.set(shop, plan);
  cache.delete(shop);
}

function planSettings() {
  const partnerOrgId = process.env.SHOPIFY_PARTNER_ORG_ID;
  const partnerToken = process.env.SHOPIFY_PARTNER_API_ACCESS_TOKEN;
  const appGid = process.env.SHOPIFY_APP_GID;
  const appHandle = process.env.SHOPIFY_APP_HANDLE;
  const growthHandle = process.env.SHOPIFY_GROWTH_PLAN_HANDLE;
  const proHandle = process.env.SHOPIFY_PRO_PLAN_HANDLE;
  const configured = Boolean(partnerOrgId && partnerToken && appGid && appHandle && growthHandle && proHandle);
  return {
    configured,
    partnerOrgId,
    partnerToken,
    appGid,
    appHandle,
    growthHandle,
    proHandle,
    setupMessage: configured ? null : "Shopify App Pricing is not configured in this deployment. Add the Partner API credentials, app identity, and plan handles after publishing plans in the Partner Dashboard.",
  };
}

export async function getPlanStatus(admin: Admin, shop: string): Promise<PlanStatus> {
  const settings = planSettings();
  const storeHandle = shop.replace(/\.myshopify\.com$/i, "");
  const appHandle = settings.appHandle || "giftora";
  const planSelectionUrl = `https://admin.shopify.com/store/${encodeURIComponent(storeHandle)}/charges/${encodeURIComponent(appHandle)}/pricing_plans`;
  if (!settings.configured) {
    return { configured: false, plan: demoPlanOverrides.get(shop) || "free", pendingPlan: null, handle: demoPlanOverrides.get(shop) || "free", billingPeriod: null, planSelectionUrl, setupMessage: settings.setupMessage };
  }
  const cached = cache.get(shop);
  if (cached && cached.expiresAt > Date.now()) return cached.status;
  try {
    const { shop: shopData } = await graphql(admin, `#graphql query GiftoraPlanShop { shop { id } }`);
    const response = await fetch(`https://partners.shopify.com/${settings.partnerOrgId}/api/2026-10/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": settings.partnerToken! },
      body: JSON.stringify({
        query: `query GiftoraActiveSubscription($appId: ID!, $shopId: ID!) { activeSubscription(appId: $appId, shopId: $shopId) { billingPeriod items { handle } } }`,
        variables: { appId: settings.appGid, shopId: shopData.id },
      }),
    });
    const body = await response.json() as { data?: { activeSubscription?: { billingPeriod?: string; items?: { handle: string }[] } | null }; errors?: { message: string }[] };
    if (!response.ok || body.errors?.length || !body.data) {
      throw new Error(body.errors?.[0]?.message || `Partner API HTTP ${response.status}`);
    }
    const active = body.data.activeSubscription;
    const handle = active?.items?.[0]?.handle || null;
    const plan: GiftoraPlan = !active ? "free" : handle === settings.growthHandle ? "growth" : handle === settings.proHandle ? "pro" : "unknown";
    const status: PlanStatus = {
      configured: true,
      plan,
      handle,
      billingPeriod: active?.billingPeriod || null,
      planSelectionUrl,
      setupMessage: plan === "unknown" ? "Shopify reports an active plan whose handle is not mapped to Giftora's configured plans. Paid access is not enabled until the plan is mapped." : null,
    };
    cache.set(shop, { status, expiresAt: Date.now() + cacheMs });
    return status;
  } catch (error) {
    console.error("Giftora could not verify the Shopify App Pricing subscription", { shop, error: String(error) });
    return { configured: true, plan: "unknown", handle: null, billingPeriod: null, planSelectionUrl, setupMessage: "Shopify could not verify the current plan. Giftora blocked plan-restricted changes; retry after the billing connection is available." };
  }
}

export function enforcePlanConfig(status: PlanStatus, section: "boxes" | "storefront", next: GiftoraConfig, previous: GiftoraConfig) {
  // Keep the existing app usable until Shopify App Pricing is fully configured.
  if (!status.configured || status.plan === "growth" || status.plan === "pro") return;
  if (status.plan === "unknown") throw new Error("Giftora could not verify your Shopify plan. Settings were not changed; contact support or check Plans & Pricing.");

  if (section === "boxes") {
    const fixedPrices = new Map([[3, 499], [5, 799], [7, 1099]]);
    if (next.boxes.length > 3) throw new Error("The Free plan includes three gift box sizes. View plans in Shopify to add more.");
    for (const box of next.boxes) {
      const prior = previous.boxes.find((item) => item.key === box.key);
      if ((!prior || prior.capacity !== box.capacity || prior.price !== box.price) && (fixedPrices.get(box.capacity) !== box.price)) {
        throw new Error("The Free plan uses preset 3, 5, and 7 item boxes with fixed prices. View plans in Shopify to customize sizes or prices.");
      }
    }
  }

  if (section === "storefront") {
    const freeTemplates = new Set(["classic", "minimal", "birthday"]);
    if (!freeTemplates.has(next.studio.templateId) || (next.studio.schedule.enabled && !freeTemplates.has(next.studio.schedule.templateId))) {
      throw new Error("Premium and festive templates require a paid plan. View plans in Shopify to continue.");
    }
  }
}
