# Giftora

Giftora is a Shopify React Router app using TypeScript, Polaris web components, Prisma, PostgreSQL in hosted environments, and a plain-JavaScript/CSS theme app extension.

## Shopify app identity

`npm run dev` runs `shopify app dev` without a `--config` argument, so Shopify CLI uses `shopify.app.toml` by default. Its client ID is `0dfb512ed288e922af6c190ef4c0ad95`, matching the Giftora app connected to the development store. `shopify.app.giftora.toml` points to the other Partner app, client ID `21d54b1f3c8fdab9e002feaa18960ef1`. Both files are retained.

The active config requests `write_products`, which covers product reads and writes. The app-owned installation metafield does not need an extra access scope.

## PostgreSQL connection

The Prisma schema uses `DATABASE_URL` for app queries and `DIRECT_URL` for migrations. With Prisma Postgres, set the Railway Giftora service variables to reference the database service's **pooled** connection for `DATABASE_URL` and **direct** connection for `DIRECT_URL`. In Railway's variable reference syntax, the values have this form:

```text
DATABASE_URL=${{prisma-postgres-almond-pebble.DATABASE_URL_POOLED}}
DIRECT_URL=${{prisma-postgres-almond-pebble.DATABASE_URL}}
```

Select the database service and variable names from Railway's reference picker if they differ in your environment. Do not commit the connection strings or paste them into source files. Prisma recommends pooled connections for runtime and direct connections for migrations. [Prisma connection guidance](https://www.prisma.io/docs/postgres/database/connecting-to-your-database) · [Railway variable references](https://docs.railway.com/variables/reference)

The supplied credentials were exposed in chat. Rotate them in Prisma Postgres, then update the Railway variable references before deploying. The old SQLite file `prisma/dev.sqlite` and SQLite migration files are preserved. The PostgreSQL bootstrap marks the historical SQLite migrations as already accounted for, applies a new PostgreSQL baseline, and stops if the target database is not empty or has an unfamiliar migration history. It does not copy SQLite rows or Shopify session tokens; the app will need a fresh Shopify login and Giftora settings must be saved again in PostgreSQL.

## Deploying to Vercel

This project uses the official React Router Vercel preset and server-side rendering. In Vercel, set the project root to this repository, framework preset to **React Router**, build command to `npm run build`, and output settings to **default/automatic**. Add these environment variables for Production (and Preview if you intend to test previews):

- `SHOPIFY_APP_URL`: the stable public HTTPS URL for this app, such as your Vercel production domain or custom domain.
- `SHOPIFY_API_KEY`: the API key/client ID from the active `shopify.app.toml` Shopify app.
- `SHOPIFY_API_SECRET`: that same app's secret from the Shopify Partner dashboard.
- `SCOPES`: `write_products`.
- For Shopify App Pricing, configure public plans in the Partner Dashboard first. Then set `SHOPIFY_PARTNER_ORG_ID`, `SHOPIFY_PARTNER_API_ACCESS_TOKEN` (Partner API client with Manage apps access), `SHOPIFY_APP_GID`, `SHOPIFY_APP_HANDLE`, `SHOPIFY_GROWTH_PLAN_HANDLE`, and `SHOPIFY_PRO_PLAN_HANDLE`. Keep these as server-side secrets/configuration; do not commit credentials.
- `DATABASE_URL`: the rotated Prisma Postgres pooled URL.
- `DIRECT_URL`: the rotated Prisma Postgres direct URL.

Set the Shopify app's application URL to the stable production domain and its allowed redirect URL to `https://<your-domain>/auth/callback`. Do not use a per-deployment Vercel preview URL as the production app URL. The Vercel build generates Prisma Client; apply the PostgreSQL migrations once from a trusted environment with `DIRECT_URL` configured before opening the deployed app. Do not run the database bootstrap as a serverless function or on each request.

## Setup and development

Set `DATABASE_URL` to the pooled URL and `DIRECT_URL` to the direct URL in the host environment. For local development, copy `.env.example` to `.env` and fill both values using newly generated credentials. The database bootstrap loads `.env` itself, including when Shopify CLI runs it as a predev command.

```powershell
npm.cmd install
npm.cmd run setup
npm.cmd run dev
```

`npm run setup` generates Prisma Client and safely bootstraps/migrates the configured PostgreSQL database. The bootstrap only baselines an empty PostgreSQL schema; it never resets or drops existing tables. Do not run it against a database containing unrelated data.

## Merchant setup

Open Giftora in Shopify admin and configure the three box sizes, active status, capacity, fixed box prices, optional box images/descriptions, designs, eligible products and per-product quantity limits. Use **Create Gift Box product** to create an active product with one size variant per box, or select an existing **Gift Box** product and map its variants. Saving validates the settings, updates linked variant prices, stores the config in the existing `GiftoraSettings` JSON field, and syncs it to the app installation's `giftora.settings` metafield.

The Gift Box product is the cart's purchasable container, while the Gift Builder app block is the storefront widget. Giftora tags the linked container product `gift-box`. Remove that product from any manually curated Featured collection. For automatic collections, add a condition that excludes products tagged `gift-box`. Keep the product active and published to the Online Store so `/cart/add.js` can add the selected box variant.

## Plans and billing

Giftora follows Shopify App Pricing for this public app. Configure and publish plans in the Partner Dashboard; this app does not create charges with the legacy Admin Billing API. The Plans & Pricing page links to Shopify's hosted plan-selection page and reads the current plan from the Partner API `activeSubscription` query. The configured Growth and Pro handles must match their published Shopify plan handles. The current Growth feature set is limited to capabilities already present in the app; savings badges, paid add-ons, a second pricing mode, unlimited sizes, custom fonts, and branding removal are not implemented and are not represented as available features. Pro remains unavailable until it has distinct implemented features.

Until Partner API credentials and published plan handles are configured, plan status is shown as unverified and the plan-based write restrictions are not activated. Once connected, Free-plan writes are limited to three preset box capacities/prices and the three standard templates; paid plan checks use Shopify's active subscription state. Plan verification failures block plan-restricted changes rather than granting paid access.

In **Online Store → Pages**, create a **Build a gift** page. In the Horizon theme editor, open that page template and add **Apps → Gift Builder**. Set the heading, subheading, launch button text, cart button text, and accent colour, then save. Shoppers open the modal, choose an active box, design, eligible products and quantities, review the live total, and add the box plus selected product variants as real Shopify cart lines. Shopify charges the current price for each variant.

## Demo limitations

- The Gift Box product is created active, but the merchant must publish it to the Online Store sales channel.
- Box and selected product variants are separate cart lines, so shoppers can see the products and Shopify's actual prices. They are not yet an atomic bundle: shoppers can remove lines independently.
- Capacity and per-product limits are checked in the storefront builder, but a customer can bypass browser-side checks by modifying cart requests. Enforcing composition rules at checkout requires a deployed Shopify Cart and Checkout Validation Function and its activation/configuration.
- The Gift Box image field accepts an HTTPS image URL; direct Shopify file upload is not included.
- The legacy orders/create route acknowledges events but does not deduct component inventory. The existing `InventoryJob` schema remains for compatibility.
