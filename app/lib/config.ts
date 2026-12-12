export type GiftBox = { key: string; name: string; capacity: number; price: number; variantId: string; active: boolean; imageUrl: string; description: string };
export type GiftDesign = { id: string; name: string; color: string; imageUrl: string };
export type EligibleProduct = { id: string; handle: string; title: string; maxQuantity: number };
export type GiftoraConfig = {
  boxes: GiftBox[];
  designs: GiftDesign[];
  eligibleProducts: EligibleProduct[];
  cardMessage: { maxLength: number; required: boolean };
};
export const defaults: GiftoraConfig = {
  boxes: [
    { key: "small", name: "Small", capacity: 3, price: 499, variantId: "", active: true, imageUrl: "", description: "" },
    { key: "medium", name: "Medium", capacity: 5, price: 799, variantId: "", active: true, imageUrl: "", description: "" },
    { key: "large", name: "Large", capacity: 7, price: 1099, variantId: "", active: true, imageUrl: "", description: "" },
  ],
  designs: [
    { id: "red-gold", name: "Red & Gold", color: "#B4233D", imageUrl: "" },
    { id: "pastel-pink", name: "Pastel Pink", color: "#E9A9B7", imageUrl: "" },
    { id: "kraft-brown", name: "Kraft Brown", color: "#A87548", imageUrl: "" },
  ],
  eligibleProducts: [],
  cardMessage: { maxLength: 200, required: false },
};
const isMoney = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000000 && Math.abs(n * 100 - Math.round(n * 100)) < 0.00001;
const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

export function parseConfig(value: unknown): GiftoraConfig {
  const raw = value as Partial<GiftoraConfig> & { sizes?: { key: string; name: string; capacity: number; price: number; variantId: string }[] };
  const boxesIn = (raw?.boxes ?? raw?.sizes) as (Pick<GiftBox, "name" | "capacity" | "price" | "variantId"> & Partial<Pick<GiftBox, "active" | "imageUrl" | "description">>)[] | undefined;
  if (!Array.isArray(boxesIn) || boxesIn.length !== 3) throw new Error("Configure all three box sizes.");
  const boxes = boxesIn.map((box, index) => {
    if (typeof box.name !== "string" || !box.name.trim() || box.name.length > 40) throw new Error("Box names must contain 1–40 characters.");
    if (!Number.isInteger(box.capacity) || box.capacity < 1 || box.capacity > 20) throw new Error("Capacity must be between 1 and 20.");
    if (!isMoney(box.price)) throw new Error("Enter a valid box price with at most two decimal places.");
    if (typeof box.variantId !== "string" || (box.variantId && !/^[1-9]\d{0,19}$/.test(box.variantId))) throw new Error("Enter numeric Shopify variant IDs, or create/link the Gift Box product first.");
    const imageUrl = String(box.imageUrl ?? "").trim();
    if (imageUrl && (!/^https:\/\//i.test(imageUrl) || imageUrl.length > 2048)) throw new Error("Box images must use an HTTPS URL.");
    if (box.description != null && (typeof box.description !== "string" || box.description.length > 200)) throw new Error("Box descriptions must be 200 characters or fewer.");
    if (box.active != null && typeof box.active !== "boolean") throw new Error("Choose whether each box size is active.");
    return { key: defaults.boxes[index].key, name: box.name.trim(), capacity: box.capacity, price: box.price, variantId: box.variantId, active: box.active !== false, imageUrl, description: String(box.description ?? "").trim() };
  });
  const linked = boxes.map(box => box.variantId).filter(Boolean);
  if (new Set(linked).size !== linked.length) throw new Error("Each box size must use a different variant.");

  const designsIn = raw.designs ?? defaults.designs;
  if (!Array.isArray(designsIn) || designsIn.length < 1 || designsIn.length > 20) throw new Error("Add between 1 and 20 box designs.");
  const designs = designsIn.map((design, index) => {
    if (typeof design.name !== "string" || !design.name.trim() || design.name.length > 50 || !isColor(design.color)) throw new Error("Each design needs a name and a valid hex colour.");
    const imageUrl = String(design.imageUrl ?? "").trim();
    if (imageUrl && (!/^https:\/\//i.test(imageUrl) || imageUrl.length > 2048)) throw new Error("Design preview images must use an HTTPS URL.");
    return { id: String(design.id || `design-${index + 1}`).slice(0, 60), name: design.name.trim(), color: design.color.toUpperCase(), imageUrl };
  });
  const cardMessage = raw.cardMessage ?? defaults.cardMessage;
  if (!Number.isInteger(cardMessage.maxLength) || cardMessage.maxLength < 1 || cardMessage.maxLength > 1000) throw new Error("Card messages must allow between 1 and 1000 characters.");
  if (typeof cardMessage.required !== "boolean") throw new Error("Choose whether the card message is required.");
  const eligibleProducts = (raw.eligibleProducts ?? []).map(product => {
    if (!product?.id || !/^gid:\/\/shopify\/Product\//.test(product.id) || !/^[a-z0-9][a-z0-9-]*$/.test(product.handle) || !product.title) throw new Error("An eligible product selection is invalid. Please choose the products again.");
    const maxQuantity = product.maxQuantity ?? 20;
    if (!Number.isInteger(maxQuantity) || maxQuantity < 1 || maxQuantity > 20) throw new Error("Product quantity limits must be between 1 and 20.");
    return { id: product.id, handle: product.handle, title: product.title.slice(0, 255), maxQuantity };
  });
  if (eligibleProducts.length > 250 || new Set(eligibleProducts.map(product => product.id)).size !== eligibleProducts.length) throw new Error("Choose up to 250 different eligible products.");
  return { boxes, designs, eligibleProducts, cardMessage: { ...cardMessage } };
}
