import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { NavMenu } from "@shopify/app-bridge-react";

import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);

  // eslint-disable-next-line no-undef
  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();

  return (
    <AppProvider apiKey={apiKey} polarisUrl="https://cdn.shopify.com/shopifycloud/polaris-2.js">
      <NavMenu>
        <a href="/app">Dashboard</a>
        <a href="/app/general">Widget Settings</a>
        <a href="/app/box-sizes">Box Size</a>
        <a href="/app/storefront">Design Studio</a>
        <a href="/app/products">Manage Products</a>
        <a href="/app/plans">Pricing &amp; Plan</a>
      </NavMenu>
      <div className="giftora-app-shell">
        <header className="giftora-app-header">
          <a href="/app" className="giftora-app-brand"><span className="giftora-app-brandmark" aria-hidden="true"><span /></span><span><strong>Giftora</strong><small>GIFT BOX BUILDER</small></span></a>
          <span className="giftora-app-header-note"><span className="giftora-header-star" aria-hidden="true">✦</span> Thoughtfully made for every occasion</span>
        </header>
        <Outlet />
      </div>
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
