export type GiftBox = {
  key: string;
  name: string;
  capacity: number;
  price: number;
  pricingType?: "fixed" | "box_plus_products";
  variantId: string;
  active: boolean;
  imageUrl: string;
  description: string;
};

export type GiftDesign = { id: string; name: string; color: string; imageUrl: string };

export type GiftoraTemplateId = "classic" | "minimal" | "birthday" | "elegant-gold" | "wedding" | "diwali" | "christmas" | "valentines" | "holi" | "raksha-bandhan";
export type GiftoraStudio = {
  templateId: GiftoraTemplateId;
  typography: "serif" | "sans";
  bannerImageUrl: string;
  productCardStyle: "soft" | "framed" | "minimal";
  buttonStyle: "solid" | "outline" | "pill";
  artworkImageUrl: string;
  widgetSize?: "compact" | "medium" | "large";
  widgetDisplay?: "card" | "icon";
  schedule: { enabled: boolean; templateId: GiftoraTemplateId; startDate: string; endDate: string; automatic: boolean };
};

export const giftoraTemplates: { id: GiftoraTemplateId; name: string; description: string; color: string; typography: GiftoraStudio["typography"]; productCardStyle: GiftoraStudio["productCardStyle"]; buttonStyle: GiftoraStudio["buttonStyle"] }[] = [
  { id: "classic", name: "Classic", description: "Warm aubergine, refined serif type, and soft cards.", color: "#684477", typography: "serif", productCardStyle: "soft", buttonStyle: "solid" },
  { id: "minimal", name: "Minimal", description: "Quiet neutrals, clean sans serif type, and simple lines.", color: "#594D55", typography: "sans", productCardStyle: "minimal", buttonStyle: "outline" },
  { id: "birthday", name: "Birthday", description: "A cheerful mauve palette for celebrating someone special.", color: "#A44F70", typography: "serif", productCardStyle: "soft", buttonStyle: "pill" },
  { id: "elegant-gold", name: "Elegant Gold", description: "Muted champagne accents with a polished, formal feel.", color: "#80683F", typography: "serif", productCardStyle: "framed", buttonStyle: "solid" },
  { id: "wedding", name: "Wedding", description: "Soft mauve and warm ivory for wedding gifting.", color: "#8B687A", typography: "serif", productCardStyle: "minimal", buttonStyle: "outline" },
  { id: "diwali", name: "Diwali Festive", description: "Deep plum with a festive champagne accent.", color: "#684477", typography: "serif", productCardStyle: "framed", buttonStyle: "solid" },
  { id: "christmas", name: "Christmas & New Year", description: "A rich seasonal palette for year-end celebrations.", color: "#6C3F50", typography: "serif", productCardStyle: "framed", buttonStyle: "solid" },
  { id: "valentines", name: "Valentine's Day", description: "Romantic muted rose with a refined finish.", color: "#97546B", typography: "serif", productCardStyle: "soft", buttonStyle: "pill" },
  { id: "holi", name: "Holi", description: "A lively seasonal accent balanced with ivory and plum.", color: "#865273", typography: "sans", productCardStyle: "soft", buttonStyle: "pill" },
  { id: "raksha-bandhan", name: "Raksha Bandhan", description: "A warm celebratory style for thoughtful family gifts.", color: "#8A5A43", typography: "serif", productCardStyle: "framed", buttonStyle: "solid" },
];

export const defaultStudio: GiftoraStudio = {
  templateId: "classic",
  typography: "serif",
  bannerImageUrl: "",
  productCardStyle: "soft",
  buttonStyle: "solid",
  artworkImageUrl: "",
  schedule: { enabled: false, templateId: "diwali", startDate: "", endDate: "", automatic: false },
};

export type EligibleProduct = {
  id: string;
  handle: string;
  title: string;
  maxQuantity: number;
  allowedBoxKeys: string[];
};

export type GiftoraRecipientInfo = { enabled: boolean; required: boolean; label: string };
export type GiftoraWidgetBehavior = { rememberSelections: boolean };

export type GiftoraConfig = {
  enabled: boolean;
  giftBoxTitle: string;
  storefrontDescription: string;
  widgetHeading: string;
  widgetDescription: string;
  launchLabel: string;
  buttonLabel: string;
  accentColor: string;
  giftBoxProductId: string;
  boxes: GiftBox[];
  designs: GiftDesign[];
  studio: GiftoraStudio;
  eligibleProducts: EligibleProduct[];
  recipientInfo: GiftoraRecipientInfo;
  widgetBehavior: GiftoraWidgetBehavior;
  cardMessage: { maxLength: number; required: boolean };
};

export const defaults: GiftoraConfig = {
  enabled: true,
  giftBoxTitle: "Gift Box",
  storefrontDescription: "A little thought. A beautiful gift.",
  widgetHeading: "Create Your Gift Box",
  widgetDescription: "Choose your box size, select your favourite products and create a gift box that's uniquely yours.",
  launchLabel: "Create Your Box",
  buttonLabel: "Add gift to cart",
  accentColor: "#684477",
  giftBoxProductId: "",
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
  studio: defaultStudio,
  eligibleProducts: [],
  recipientInfo: { enabled: true, required: false, label: "Recipient name" },
  widgetBehavior: { rememberSelections: true },
  cardMessage: { maxLength: 200, required: false },
};

const isMoney = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1_000_000 && Math.abs(value * 100 - Math.round(value * 100)) < 0.00001;
const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const isVariantId = (value: unknown): value is string => typeof value === "string" && (!value || /^[1-9]\d{0,19}$/.test(value));
const isBoxKey = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,59}$/.test(value);

export function parseConfig(value: unknown): GiftoraConfig {
  const raw = (value && typeof value === "object" ? value : {}) as Partial<GiftoraConfig> & {
    sizes?: Partial<GiftBox>[];
    pricingMode?: string;
    cardCharge?: number;
  };
  const boxesIn = (raw.boxes ?? raw.sizes ?? defaults.boxes) as Partial<GiftBox>[];
  if (!Array.isArray(boxesIn) || boxesIn.length > 20) throw new Error("Configure no more than 20 box sizes.");
  const keys = new Set<string>();
  const names = new Set<string>();
  const boxes = boxesIn.map((box, index): GiftBox => {
    if (typeof box.name !== "string" || !box.name.trim() || box.name.trim().length > 40) throw new Error("Box names must contain 1–40 characters.");
    const normalizedName = box.name.trim().toLocaleLowerCase();
    if (names.has(normalizedName)) throw new Error("Box size names must be unique.");
    names.add(normalizedName);
    if (!Number.isInteger(box.capacity) || Number(box.capacity) < 1 || Number(box.capacity) > 20) throw new Error("Capacity must be between 1 and 20.");
    if (!isMoney(box.price)) throw new Error("Enter a valid box price with at most two decimal places.");
    if (!isVariantId(box.variantId ?? "")) throw new Error("Use a numeric Shopify variant ID, or leave it unlinked until you create the Gift Box product.");
    const key = box.key ?? defaults.boxes[index]?.key ?? `box-${index + 1}`;
    if (!isBoxKey(key) || keys.has(key)) throw new Error("Each box size needs a unique valid key.");
    keys.add(key);
    const imageUrl = String(box.imageUrl ?? "").trim();
    if (imageUrl && (!/^https:\/\//i.test(imageUrl) || imageUrl.length > 2048)) throw new Error("Box images must use an HTTPS URL.");
    if (box.description != null && (typeof box.description !== "string" || box.description.length > 200)) throw new Error("Box descriptions must be 200 characters or fewer.");
    if (box.active != null && typeof box.active !== "boolean") throw new Error("Choose whether each box size is enabled.");
    const pricingType = box.pricingType === "box_plus_products" ? "box_plus_products" : "fixed";
    return { key, name: box.name.trim(), capacity: Number(box.capacity), price: Number(box.price), pricingType, variantId: box.variantId || "", active: box.active !== false, imageUrl, description: String(box.description ?? "").trim() };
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
  if (new Set(designs.map(design => design.id)).size !== designs.length) throw new Error("Each design needs a unique ID.");

  const studioIn = {
    ...defaultStudio,
    ...(raw.studio ?? {}),
    schedule: { ...defaultStudio.schedule, ...(raw.studio?.schedule ?? {}) },
  } as GiftoraStudio;
  const templateIds = new Set(giftoraTemplates.map(template => template.id));
  const isImageUrl = (value: unknown) => typeof value === "string" && (!value || (/^https:\/\//i.test(value) && value.length <= 2048));
  if (!templateIds.has(studioIn.templateId) || !templateIds.has(studioIn.schedule?.templateId)) throw new Error("Choose a valid Giftora template.");
  if (!("serif sans".split(" ").includes(studioIn.typography))) throw new Error("Choose a valid type style.");
  if (!("soft framed minimal".split(" ").includes(studioIn.productCardStyle))) throw new Error("Choose a valid product card style.");
  if (!("solid outline pill".split(" ").includes(studioIn.buttonStyle))) throw new Error("Choose a valid button style.");
  if (!isImageUrl(studioIn.bannerImageUrl) || !isImageUrl(studioIn.artworkImageUrl)) throw new Error("Design images must use an HTTPS URL no longer than 2048 characters.");
  const scheduleIn = studioIn.schedule;
  if (typeof scheduleIn.enabled !== "boolean" || typeof scheduleIn.automatic !== "boolean") throw new Error("Choose whether scheduled themes are enabled.");
  const isDate = (value: string) => {
    if (!value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!isDate(scheduleIn.startDate) || !isDate(scheduleIn.endDate) || (scheduleIn.startDate && scheduleIn.endDate && scheduleIn.startDate > scheduleIn.endDate)) throw new Error("Enter a valid theme schedule with an end date on or after its start date.");
  const studio: GiftoraStudio = {
    templateId: studioIn.templateId,
    typography: studioIn.typography,
    bannerImageUrl: studioIn.bannerImageUrl.trim(),
    productCardStyle: studioIn.productCardStyle,
    buttonStyle: studioIn.buttonStyle,
    artworkImageUrl: studioIn.artworkImageUrl.trim(),
    widgetSize: studioIn.widgetSize === "compact" || studioIn.widgetSize === "large" ? studioIn.widgetSize : "medium",
    widgetDisplay: studioIn.widgetDisplay === "icon" ? "icon" : "card",
    schedule: { ...scheduleIn },
  };

  const cardMessage = raw.cardMessage ?? defaults.cardMessage;
  if (!Number.isInteger(cardMessage.maxLength) || cardMessage.maxLength < 1 || cardMessage.maxLength > 1000) throw new Error("Card messages must allow between 1 and 1000 characters.");
  if (typeof cardMessage.required !== "boolean") throw new Error("Choose whether the card message is required.");

  const recipientInfo = { ...defaults.recipientInfo, ...(raw.recipientInfo ?? {}) };
  if (typeof recipientInfo.enabled !== "boolean" || typeof recipientInfo.required !== "boolean" || (recipientInfo.required && !recipientInfo.enabled)) throw new Error("Choose valid recipient information settings.");
  if (typeof recipientInfo.label !== "string" || !recipientInfo.label.trim() || recipientInfo.label.length > 60) throw new Error("Recipient field label must contain 1–60 characters.");
  const widgetBehavior = { ...defaults.widgetBehavior, ...(raw.widgetBehavior ?? {}) };
  if (typeof widgetBehavior.rememberSelections !== "boolean") throw new Error("Choose whether to remember gift builder selections.");

  const eligibleProductsIn = raw.eligibleProducts ?? [];
  if (!Array.isArray(eligibleProductsIn)) throw new Error("Eligible products must be a list.");
  const eligibleProducts = eligibleProductsIn.map(product => {
    if (!product?.id || !/^gid:\/\/shopify\/Product\//.test(product.id) || !/^[a-z0-9][a-z0-9-]*$/.test(product.handle) || !product.title) throw new Error("An eligible product selection is invalid. Please choose the products again.");
    const maxQuantity = product.maxQuantity ?? 20;
    if (!Number.isInteger(maxQuantity) || maxQuantity < 1 || maxQuantity > 20) throw new Error("Product quantity limits must be between 1 and 20.");
    const allowedBoxKeys = product.allowedBoxKeys ?? boxes.map(box => box.key);
    if (!Array.isArray(allowedBoxKeys) || allowedBoxKeys.some(key => !keys.has(key)) || new Set(allowedBoxKeys).size !== allowedBoxKeys.length) throw new Error(`Box restrictions for ${product.title} are invalid. Choose from the configured box sizes.`);
    return { id: product.id, handle: product.handle, title: product.title.slice(0, 255), maxQuantity, allowedBoxKeys };
  });
  if (eligibleProducts.length > 250 || new Set(eligibleProducts.map(product => product.id)).size !== eligibleProducts.length) throw new Error("Choose up to 250 different eligible products.");

  const textField = (key: string, fallback: string, max: number) => {
    const field = (raw as Record<string, unknown>)[key];
    const result = field == null ? fallback : field;
    if (typeof result !== "string" || result.trim().length < 1 || result.length > max) throw new Error(`${key} must contain 1–${max} characters.`);
    return result.trim();
  };
  if (typeof raw.enabled !== "boolean" && raw.enabled != null) throw new Error("Choose whether the Gift Box Builder is enabled.");
  if (!isColor(raw.accentColor ?? defaults.accentColor)) throw new Error("Choose a valid accent colour.");
  const giftBoxProductId = String(raw.giftBoxProductId ?? "");
  if (giftBoxProductId && !/^gid:\/\/shopify\/Product\//.test(giftBoxProductId)) throw new Error("Choose a valid Gift Box product.");

  return {
    enabled: raw.enabled ?? defaults.enabled,
    giftBoxTitle: textField("giftBoxTitle", defaults.giftBoxTitle, 80),
    storefrontDescription: textField("storefrontDescription", defaults.storefrontDescription, 500),
    widgetHeading: textField("widgetHeading", defaults.widgetHeading, 100),
    widgetDescription: textField("widgetDescription", defaults.widgetDescription, 300),
    launchLabel: textField("launchLabel", defaults.launchLabel, 50),
    buttonLabel: textField("buttonLabel", defaults.buttonLabel, 50),
    accentColor: String(raw.accentColor ?? defaults.accentColor).toUpperCase(),
    giftBoxProductId,
    boxes,
    designs,
    studio,
    eligibleProducts,
    recipientInfo: { ...recipientInfo, label: recipientInfo.label.trim() },
    widgetBehavior,
    cardMessage: { maxLength: cardMessage.maxLength, required: cardMessage.required },
  };
}
