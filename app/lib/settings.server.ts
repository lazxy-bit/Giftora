import db from "../db.server.ts";
import { defaults, parseConfig, type GiftoraConfig } from "./config.ts";
import { graphql, checkErrors, type Admin } from "./graphql.server.ts";

export type ExistingGiftBox = {
  id: string;
  title: string;
  handle: string;
  status: string;
  options: { name: string; values: string[] }[];
  variants: { nodes: { id: string; title: string; price: string; availableForSale: boolean; selectedOptions: { name: string; value: string }[] }[] };
};

export type ShopifyProductCard = {
  id: string;
  title: string;
  handle: string;
  status: string;
  imageUrl: string;
  imageAlt: string;
  price: string;
  currencyCode: string;
  available: boolean;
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
      shop { id }
      currentAppInstallation {
        id
        metafield(namespace: "giftora", key: "settings") { value }
      }
    }`);
  const expected = JSON.stringify(config);
  const studioConfig = JSON.stringify({
    activeTheme: config.studio.templateId,
    colors: { accent: config.accentColor },
    boxSizes: config.boxes,
    ribbonOptions: config.designs,
    allowCustomerRibbonChoice: config.designs.length > 1,
    allowGiftMessage: config.cardMessage.enabled,
  });
  let isCurrent = false;
  try { isCurrent = JSON.stringify(JSON.parse(installation.currentAppInstallation.metafield?.value || "null")) === expected; }
  catch { /* Replace a missing or invalid storefront configuration below. */ }
  if (!isCurrent) {
    const result = await graphql(admin, `#graphql
      mutation GiftoraRepairStorefrontSettings($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) { userErrors { field message } }
      }`, {
      metafields: [
        { ownerId: installation.currentAppInstallation.id, namespace: "giftora", key: "settings", type: "json", value: expected },
        { ownerId: installation.shop.id, namespace: "giftora", key: "studio_config", type: "json", value: studioConfig },
      ],
    });
    checkErrors(result.metafieldsSet);
  }
  await db.giftoraSettings.update({ where: { shop }, data: { syncedAt: new Date() } });
  return config;
}

export async function findGiftBoxProducts(admin: Admin, title = "Gift Box"): Promise<ExistingGiftBox[]> {
  const query = `title:'${title.replace(/[\\'\"]/g, "")}'`;
  const result = await graphql(admin, `#graphql
    query GiftoraExistingProducts($query: String!) {
      products(first: 50, query: $query) {
        nodes { id title handle status options { name values } variants(first: 100) { nodes { id title price availableForSale selectedOptions { name value } } } }
      }
    }`, { query });
  const nodes = Array.isArray(result?.products?.nodes) ? result.products.nodes : [];
  return nodes.filter((product: { title?: string } | null) => product?.title?.toLowerCase() === title.toLowerCase()) as ExistingGiftBox[];
}

const productCardFields = `
  id title handle status availableForSale
  featuredImage { url altText }
  priceRangeV2 { minVariantPrice { amount currencyCode } }
  variants(first: 100) { nodes { availableForSale } }
`;

function toProductCard(product: any): ShopifyProductCard {
  const price = product.priceRangeV2?.minVariantPrice;
  return {
    id: product.id,
    title: product.title,
    handle: product.handle,
    status: product.status,
    imageUrl: product.featuredImage?.url || "",
    imageAlt: product.featuredImage?.altText || product.title,
    price: price?.amount || "0",
    currencyCode: price?.currencyCode || "",
    available: product.status === "ACTIVE" && Boolean(product.availableForSale) && product.variants?.nodes?.some((variant: { availableForSale: boolean }) => variant.availableForSale),
  };
}

export async function searchShopifyProducts(admin: Admin, search: string, selectedIds: string[] = []) {
  const query = search.trim().slice(0, 100);
  const [matches, selected] = await Promise.all([
    graphql(admin, `#graphql
      query GiftoraProductSearch($query: String!) {
        products(first: 50, query: $query, sortKey: TITLE) { nodes { ${productCardFields} } }
      }`, { query }),
    selectedIds.length ? graphql(admin, `#graphql
      query GiftoraSelectedProducts($ids: [ID!]!) {
        nodes(ids: $ids) { ... on Product { ${productCardFields} } }
      }`, { ids: selectedIds }) : Promise.resolve({ nodes: [] }),
  ]);
  const products = new Map<string, ShopifyProductCard>();
  const matchNodes = Array.isArray(matches?.products?.nodes) ? matches.products.nodes : [];
  const selectedNodes = Array.isArray(selected?.nodes) ? selected.nodes : [];
  for (const product of [...matchNodes, ...selectedNodes].filter(Boolean)) {
    const card = toProductCard(product);
    products.set(card.id, card);
  }
  return [...products.values()];
}

export async function createGiftBoxProduct(admin: Admin, configInput: unknown) {
  const config = parseConfig(configInput);
  const existing = await findGiftBoxProducts(admin, config.giftBoxTitle);
  if (existing.length) throw new Error("A Gift Box product already exists. Use ‘Link existing Gift Box variants’ and select its matching variants.");
  const created = await graphql(admin, `#graphql
    mutation GiftoraCreateGiftBox($product: ProductCreateInput!) {
      productCreate(product: $product) {
        userErrors { field message }
        product { id variants(first: 10) { nodes { id title selectedOptions { name value } } } }
      }
    }`, { product: { title: config.giftBoxTitle, status: "ACTIVE", productOptions: [{ name: "Size", values: config.boxes.map(box => ({ name: box.name })) }] } });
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
  return { ...config, giftBoxProductId: product.id, boxes: linkedBoxes };
}

export async function createBoxVariant(admin: Admin, productId: string, box: GiftoraConfig["boxes"][number], expectedTitle: string) {
  const result = await graphql(admin, `#graphql
    query GiftoraBoxProductOptions($id: ID!) {
      product(id: $id) { id title options { name values } }
    }`, { id: productId });
  const product = result.product;
  if (!product || product.title.toLowerCase() !== expectedTitle.toLowerCase()) throw new Error(`Select the Shopify product named ${expectedTitle}.`);
  if (!Array.isArray(product.options) || product.options.length !== 1 || product.options[0]?.name?.toLowerCase() !== "size") throw new Error("Giftora can add box variants only when the Gift Box product has one option named Size. Add a matching Size option in Shopify, then try again.");
  if ((product.options[0]?.values || []).some((value: string) => value.toLowerCase() === box.name.toLowerCase())) throw new Error(`A ${box.name} variant already exists. Choose it from the variant list instead.`);
  const created = await graphql(admin, `#graphql
    mutation GiftoraAddBoxVariant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkCreate(productId: $productId, variants: $variants) {
        userErrors { field message }
        productVariants { id }
      }
    }`, { productId, variants: [{ price: box.price.toFixed(2), optionValues: [{ optionName: "Size", name: box.name }] }] });
  checkErrors(created.productVariantsBulkCreate);
  const id = created.productVariantsBulkCreate.productVariants?.[0]?.id;
  if (!id) throw new Error("Shopify did not return the new box variant ID.");
  return id.split("/").pop() as string;
}

export async function linkGiftBoxVariants(admin: Admin, productId: string, variantIds: string[], configInput: unknown) {
  const config = parseConfig(configInput);
  if (!/^gid:\/\/shopify\/Product\//.test(productId) || variantIds.length !== config.boxes.length || variantIds.some(id => !/^gid:\/\/shopify\/ProductVariant\//.test(id)) || new Set(variantIds).size !== config.boxes.length) throw new Error("Select one different Gift Box variant for each box size.");
  const result = await graphql(admin, `#graphql
    query GiftoraLinkVariants($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id title selectedOptions { name value } product { id title } } } }`, { ids: variantIds });
  const variants = result.nodes;
  if (variants.some((variant: { id: string; product: { id: string; title: string } } | null) => !variant || variant.product.id !== productId || variant.product.title.toLowerCase() !== config.giftBoxTitle.toLowerCase())) throw new Error(`Selected variants must belong to the ${config.giftBoxTitle} product.`);
  const linkedBoxes = config.boxes.map((box, index) => ({ ...box, variantId: variants[index].id.split("/").pop() }));
  await updateBoxPrices(admin, productId, linkedBoxes);
  return { ...config, giftBoxProductId: productId, boxes: linkedBoxes };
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

async function publishGiftBoxProduct(admin: Admin, productId: string) {
  const result = await graphql(admin, `#graphql
    query GiftoraOnlineStorePublication {
      publications(first: 50) { nodes { id name } }
    }`);
  const onlineStore = result.publications.nodes.find((publication: { name: string }) => publication.name.toLowerCase() === "online store");
  if (!onlineStore) throw new Error("Gift Box settings were saved, but Shopify did not return the Online Store publication. Publish the Gift Box product to Online Store in Shopify Admin before testing checkout.");
  const published = await graphql(admin, `#graphql
    mutation GiftoraPublishBoxProduct($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }`, { id: productId, input: [{ publicationId: onlineStore.id }] });
  checkErrors(published.publishablePublish);
}

export async function saveSettings(admin: Admin, shop: string, input: unknown) {
  const config = parseConfig(input);
  const linked = config.boxes.filter(box => box.variantId);
  if (linked.length) {
    const ids = linked.map(box => `gid://shopify/ProductVariant/${box.variantId}`);
    const { nodes } = await graphql(admin, `#graphql
      query GiftoraBoxVariants($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id product { id title } } } }`, { ids });
    if (nodes.length !== linked.length || nodes.some((node: { product: { title: string } } | null) => !node || node.product.title.toLowerCase() !== config.giftBoxTitle.toLowerCase())) throw new Error(`Each linked variant must belong to the Shopify product named ${config.giftBoxTitle}.`);
    if (new Set(nodes.map((node: { product: { id: string } }) => node.product.id)).size !== 1) throw new Error("All box variants must belong to one Gift Box product.");
    if (config.giftBoxProductId && config.giftBoxProductId !== nodes[0].product.id) throw new Error("The linked variants do not belong to the selected Gift Box product.");
    config.giftBoxProductId = nodes[0].product.id;
    if (nodes[0].product.title !== config.giftBoxTitle) {
      const renamed = await graphql(admin, `#graphql
        mutation GiftoraRenameBoxProduct($product: ProductUpdateInput!) {
          productUpdate(product: $product) { userErrors { field message } }
        }`, { product: { id: nodes[0].product.id, title: config.giftBoxTitle } });
      checkErrors(renamed.productUpdate);
    }
    await updateBoxPrices(admin, nodes[0].product.id, linked);
  }
  const productIds = config.eligibleProducts.map(product => product.id);
  if (productIds.length) {
    const { nodes } = await graphql(admin, `#graphql
      query GiftoraEligibleProducts($ids: [ID!]!) { nodes(ids: $ids) { ... on Product { id handle title } } }`, { ids: productIds });
    if (nodes.some((node: { id: string } | null) => !node)) throw new Error("An eligible product no longer exists. Choose the eligible products again.");
    const restrictions = new Map(config.eligibleProducts.map(product => [product.id, product]));
    config.eligibleProducts = nodes.map((product: { id: string; handle: string; title: string }) => ({
      ...product,
      maxQuantity: restrictions.get(product.id)?.maxQuantity ?? 20,
      allowedBoxKeys: restrictions.get(product.id)?.allowedBoxKeys ?? config.boxes.map(box => box.key),
    }));
  }
  await db.giftoraSettings.upsert({ where: { shop }, create: { shop, config: JSON.stringify(config) }, update: { config: JSON.stringify(config), syncedAt: null } });
  await ensureStorefrontSettings(admin, shop, config);
  if (config.giftBoxProductId) {
    // Catalog organization and sales-channel publishing are supplementary setup
    // tasks. They must not block saving valid settings or unlocking the next step.
    try { await tagGiftBoxProduct(admin, config.giftBoxProductId); }
    catch (error) { console.warn("Giftora could not tag the Gift Box product", { shop, error }); }
    try { await publishGiftBoxProduct(admin, config.giftBoxProductId); }
    catch (error) { console.warn("Giftora could not publish the Gift Box product", { shop, error }); }
  }
  return config;
}

export async function saveSettingsSection(admin: Admin, shop: string, section: "general" | "boxes" | "products" | "storefront", patch: Partial<GiftoraConfig>) {
  const current = await getSettings(shop);
  const keys: Record<typeof section, (keyof GiftoraConfig)[]> = {
    general: ["enabled", "giftBoxTitle", "storefrontDescription", "widgetHeading", "widgetDescription", "launchLabel", "buttonLabel", "cardMessage", "recipientInfo", "widgetBehavior"],
    boxes: ["boxes", "giftBoxProductId"],
    products: ["eligibleProducts"],
    storefront: ["designs", "accentColor", "studio"],
  };
  const next = { ...current.config };
  for (const key of keys[section]) if (key in patch) Object.assign(next, { [key]: patch[key] });
  return saveSettings(admin, shop, next);
}
