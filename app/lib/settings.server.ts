import db from "../db.server";
import { defaults, parseConfig, type GiftoraConfig } from "./config";
import { graphql, checkErrors, type Admin } from "./graphql.server";

export type ExistingGiftBox = {
  id: string;
  title: string;
  handle: string;
  variants: { nodes: { id: string; title: string; price: string; selectedOptions: { name: string; value: string }[] }[] };
};

export async function getSettings(shop: string) {
  const row = await db.giftoraSettings.findUnique({ where: { shop } });
  let config = defaults;
  let hasSavedSettings = false;
  if (row) {
    try { config = parseConfig(JSON.parse(row.config)); hasSavedSettings = true; }
    catch (error) { console.error("Invalid saved Giftora configuration", { shop, error: String(error) }); }
  }
  return { config, syncedAt: row?.syncedAt?.toISOString() || null, hasSavedSettings };
}

export async function ensureStorefrontSettings(admin: Admin, shop: string, input: unknown) {
  const config = parseConfig(input);
  const installation = await graphql(admin, `#graphql
    query GiftoraCurrentInstallationSettings {
      currentAppInstallation {
        id
        metafield(namespace: "giftora", key: "settings") { value }
      }
    }`);
  const expected = JSON.stringify(config);
  let isCurrent = false;
  try { isCurrent = JSON.stringify(JSON.parse(installation.currentAppInstallation.metafield?.value || "null")) === expected; }
  catch { /* Replace a missing or invalid storefront configuration below. */ }
  if (!isCurrent) {
    const result = await graphql(admin, `#graphql
      mutation GiftoraRepairStorefrontSettings($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) { userErrors { field message } }
      }`, { metafields: [{ ownerId: installation.currentAppInstallation.id, namespace: "giftora", key: "settings", type: "json", value: expected }] });
    checkErrors(result.metafieldsSet);
  }
  await db.giftoraSettings.update({ where: { shop }, data: { syncedAt: new Date() } });
  return config;
}

export async function findGiftBoxProducts(admin: Admin): Promise<ExistingGiftBox[]> {
  const result = await graphql(admin, `#graphql
    query GiftoraExistingProducts {
      products(first: 50, query: "title:'Gift Box'") {
        nodes { id title handle variants(first: 100) { nodes { id title price selectedOptions { name value } } } }
      }
    }`);
  return result.products.nodes.filter((product: { title: string }) => product.title.toLowerCase() === "gift box") as ExistingGiftBox[];
}

export async function createGiftBoxProduct(admin: Admin, configInput: unknown) {
  const config = parseConfig(configInput);
  const existing = await findGiftBoxProducts(admin);
  if (existing.length) throw new Error("A Gift Box product already exists. Use ‘Link existing Gift Box variants’ and select its matching variants.");
  const created = await graphql(admin, `#graphql
    mutation GiftoraCreateGiftBox($product: ProductCreateInput!) {
      productCreate(product: $product) {
        userErrors { field message }
        product { id variants(first: 10) { nodes { id title selectedOptions { name value } } } }
      }
    }`, { product: { title: "Gift Box", status: "ACTIVE", productOptions: [{ name: "Size", values: config.boxes.map(box => ({ name: box.name })) }] } });
  checkErrors(created.productCreate);
  const product = created.productCreate.product;
  if (!product?.id || !product.variants.nodes.length) throw new Error("Shopify created the Gift Box product without its first variant.");
  const first = product.variants.nodes[0];
  const firstSize = first.selectedOptions.find((option: { name: string }) => option.name === "Size")?.value ?? config.boxes[0].name;
  const missing = config.boxes.filter(box => box.name.toLowerCase() !== String(firstSize).toLowerCase());
  if (missing.length) {
    const added = await graphql(admin, `#graphql
      mutation GiftoraCreateBoxVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkCreate(productId: $productId, variants: $variants) {
          userErrors { field message }
          productVariants { id title selectedOptions { name value } }
        }
      }`, { productId: product.id, variants: missing.map(box => ({ price: box.price.toFixed(2), optionValues: [{ optionName: "Size", name: box.name }] })) });
    checkErrors(added.productVariantsBulkCreate);
  }
  const all = await graphql(admin, `#graphql
    query GiftoraCreatedVariants($id: ID!) { product(id: $id) { variants(first: 100) { nodes { id title selectedOptions { name value } } } } }`, { id: product.id });
  const variants = all.product.variants.nodes;
  const linkedBoxes = config.boxes.map(box => {
    const variant = variants.find((candidate: { title: string; selectedOptions: { name: string; value: string }[] }) => {
      const size = candidate.selectedOptions.find(option => option.name === "Size")?.value ?? candidate.title;
      return size.toLowerCase() === box.name.toLowerCase();
    });
    if (!variant) throw new Error(`Shopify created the product but its ${box.name} variant could not be identified. Open the Gift Box product and link variants manually.`);
    return { ...box, variantId: variant.id.split("/").pop() };
  });
  await updateBoxPrices(admin, product.id, linkedBoxes);
  return { ...config, boxes: linkedBoxes };
}

export async function linkGiftBoxVariants(admin: Admin, productId: string, variantIds: string[], configInput: unknown) {
  const config = parseConfig(configInput);
  if (!/^gid:\/\/shopify\/Product\//.test(productId) || variantIds.length !== 3 || variantIds.some(id => !/^gid:\/\/shopify\/ProductVariant\//.test(id)) || new Set(variantIds).size !== 3) throw new Error("Select one different Gift Box variant for each size.");
  const result = await graphql(admin, `#graphql
    query GiftoraLinkVariants($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id title selectedOptions { name value } product { id title } } } }`, { ids: variantIds });
  const variants = result.nodes;
  if (variants.some((variant: { id: string; product: { id: string; title: string } } | null) => !variant || variant.product.id !== productId || variant.product.title.toLowerCase() !== "gift box")) throw new Error("Selected variants must belong to the Gift Box product.");
  const linkedBoxes = config.boxes.map((box, index) => ({ ...box, variantId: variants[index].id.split("/").pop() }));
  await updateBoxPrices(admin, productId, linkedBoxes);
  return { ...config, boxes: linkedBoxes };
}

async function updateBoxPrices(admin: Admin, productId: string, boxes: GiftoraConfig["boxes"]) {
  const result = await graphql(admin, `#graphql
    mutation GiftoraPrices($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } }
    }`, { productId, variants: boxes.map(box => ({ id: `gid://shopify/ProductVariant/${box.variantId}`, price: box.price.toFixed(2) })) });
  checkErrors(result.productVariantsBulkUpdate);
}

async function tagGiftBoxProduct(admin: Admin, productId: string) {
  const result = await graphql(admin, `#graphql
    mutation GiftoraTagProduct($id: ID!, $tags: [String!]!) {
      tagsAdd(id: $id, tags: $tags) { userErrors { field message } }
    }`, { id: productId, tags: ["gift-box"] });
  checkErrors(result.tagsAdd);
}

export async function saveSettings(admin: Admin, shop: string, input: unknown) {
  const config = parseConfig(input);
  const linked = config.boxes.filter(box => box.variantId);
  if (linked.length && linked.length !== config.boxes.length) throw new Error("Link all three box variants before saving, or clear the variant IDs and save the rest of your setup.");
  if (linked.length) {
    const ids = linked.map(box => `gid://shopify/ProductVariant/${box.variantId}`);
    const { nodes } = await graphql(admin, `#graphql
      query GiftoraBoxVariants($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id product { id title } } } }`, { ids });
    if (nodes.some((node: { product: { title: string } } | null) => !node || node.product.title.toLowerCase() !== "gift box")) throw new Error("Each linked variant must belong to the Shopify product named Gift Box.");
    if (new Set(nodes.map((node: { product: { id: string } }) => node.product.id)).size !== 1) throw new Error("All box variants must belong to one Gift Box product.");
    await updateBoxPrices(admin, nodes[0].product.id, config.boxes);
    await tagGiftBoxProduct(admin, nodes[0].product.id);
  }
  const productIds = config.eligibleProducts.map(product => product.id);
  if (productIds.length) {
    const { nodes } = await graphql(admin, `#graphql
      query GiftoraEligibleProducts($ids: [ID!]!) { nodes(ids: $ids) { ... on Product { id handle title } } }`, { ids: productIds });
    if (nodes.some((node: { id: string } | null) => !node)) throw new Error("An eligible product no longer exists. Choose the eligible products again.");
    const limits = new Map(config.eligibleProducts.map(product => [product.id, product.maxQuantity]));
    config.eligibleProducts = nodes.map((product: { id: string; handle: string; title: string }) => ({ ...product, maxQuantity: limits.get(product.id) ?? 20 }));
  }
  await db.giftoraSettings.upsert({ where: { shop }, create: { shop, config: JSON.stringify(config) }, update: { config: JSON.stringify(config), syncedAt: null } });
  await ensureStorefrontSettings(admin, shop, config);
  return config;
}
