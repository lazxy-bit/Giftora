import { createHash } from "node:crypto";
import db from "../db.server";
import { graphql, checkErrors, type Admin } from "./graphql.server";
import { collectItems, type OrderLine } from "./order-items";
type Change = { inventoryItemId: string; locationId: string; delta: number };
export async function processOrder(admin: Admin, shop: string, order: { id: string | number; line_items: OrderLine[] }) {
  const id = createHash("sha256").update(shop + ":" + order.id).digest("hex");
  let job = await db.inventoryJob.findUnique({ where: { id } });
  if (job?.status === "done") return;
  if (!job) {
    // Store the immutable payload before planning so failures are visible in admin.
    job = await db.inventoryJob.create({ data: { id, shop, orderId: String(order.id), changes: JSON.stringify({ lines: order.line_items.map(line => ({ variant_id: line.variant_id, quantity: line.quantity, properties: line.properties?.filter(p => ["_giftora", "_item_ids"].includes(p.name)) })) }) } }).catch(async (error: unknown) => {
      const existing = await db.inventoryJob.findUnique({ where: { id } });
      if (!existing) throw error;
      return existing;
    });
  }
  try {
    if (Date.now() - job.createdAt.getTime() > 23 * 60 * 60 * 1000) throw new Error("Inventory retry window expired; reconcile stock manually before replaying.");
    let plan = JSON.parse(job.changes) as { lines?: OrderLine[]; changes?: Change[] };
    if (!plan.changes) {
      const settings = await db.giftoraSettings.findUnique({ where: { shop } });
      let boxes: string[];
      if (settings) boxes = JSON.parse(settings.config).sizes.map((s: { variantId: string }) => s.variantId);
      else {
        // Before admin setup, accept only variants of a product named exactly Gift Box.
        const ids = [...new Set((plan.lines || []).filter(l => l.properties?.some(p => p.name === "_giftora" && p.value === "1")).map(l => `gid://shopify/ProductVariant/${l.variant_id}`))];
        if (!ids.length) { await db.inventoryJob.update({ where: { id }, data: { status: "done" } }); return; }
        const data = await graphql(admin, `#graphql
          query GiftoraFallbackBoxes($ids: [ID!]!) {
            nodes(ids: $ids) { ... on ProductVariant { id product { title } } }
          }`, { ids });
        boxes = data.nodes.filter((n: { product: { title: string } } | null) => n?.product.title === "Gift Box").map((n: { id: string }) => n.id.split("/").pop());
      }
      const quantities = collectItems(plan.lines || [], new Set(boxes));
      if (quantities.size > 250) throw new Error("Order has more than 250 unique gift components; manual inventory review required.");
      const changes: Change[] = [];
      for (const [variantId, quantity] of quantities) {
        const data = await graphql(admin, `#graphql
          query GiftoraInventory($id: ID!) {
            productVariant(id: $id) {
              product { tags }
              inventoryItem {
                id tracked
                inventoryLevels(first: 250) {
                  pageInfo { hasNextPage }
                  nodes { location { id isActive fulfillsOnlineOrders } quantities(names: ["available"]) { quantity } }
                }
              }
            }
          }`, { id: `gid://shopify/ProductVariant/${variantId}` });
        const variant = data.productVariant;
        if (!variant?.product.tags.includes("gift-box")) throw new Error("Gift component is missing or no longer eligible: " + variantId);
        const item = variant.inventoryItem;
        if (!item.tracked) { console.info("Giftora skipped untracked inventory", { shop, variantId }); continue; }
        if (item.inventoryLevels.pageInfo.hasNextPage) throw new Error("More than 250 inventory locations; manual review required.");
        const levels = item.inventoryLevels.nodes.filter((l: { location: { isActive: boolean; fulfillsOnlineOrders: boolean } }) => l.location.isActive && l.location.fulfillsOnlineOrders)
          .sort((a: { location: { id: string } }, b: { location: { id: string } }) => a.location.id.localeCompare(b.location.id));
        let remaining = quantity;
        for (const level of levels) {
          const count = Math.min(remaining, Math.max(0, level.quantities[0]?.quantity || 0));
          if (count) changes.push({ inventoryItemId: item.id, locationId: level.location.id, delta: -count });
          remaining -= count;
          if (!remaining) break;
        }
        if (remaining) throw new Error("Insufficient component inventory: " + variantId);
      }
      if (changes.length > 250) throw new Error("More than 250 location adjustments; manual review required.");
      // A compare-and-set keeps concurrent webhook deliveries on the same plan.
      const serialized = JSON.stringify({ changes });
      await db.inventoryJob.updateMany({ where: { id, changes: job.changes }, data: { changes: serialized } });
      job = (await db.inventoryJob.findUnique({ where: { id } }))!;
      plan = JSON.parse(job.changes);
    }
    if (plan.changes?.length) {
      const result = await graphql(admin, `#graphql
        mutation GiftoraAdjustInventory($input: InventoryAdjustQuantitiesInput!, $key: String!) {
          inventoryAdjustQuantities(input: $input) @idempotent(key: $key) {
            userErrors { field message }
            inventoryAdjustmentGroup { createdAt }
          }
        }`, { key: id, input: { name: "available", reason: "correction", referenceDocumentUri: `gid://giftora/Order/${order.id}`, changes: plan.changes } });
      checkErrors(result.inventoryAdjustQuantities);
    }
    await db.inventoryJob.update({ where: { id }, data: { status: "done", error: null } });
  } catch (error) {
    console.error("Giftora inventory adjustment failed", { shop, orderId: String(order.id), jobId: id, error: String(error) });
    await db.inventoryJob.update({ where: { id }, data: { status: "failed", error: String(error).slice(0, 2000) } });
    throw error;
  }
}
