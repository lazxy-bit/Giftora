import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
export async function action({ request }: ActionFunctionArgs) {
  await authenticate.webhook(request);
  // Kept as a safe acknowledgement endpoint for stores that still have the legacy
  // subscription. Component inventory deduction is intentionally out of this version.
  return new Response(null, { status: 200 });
}
