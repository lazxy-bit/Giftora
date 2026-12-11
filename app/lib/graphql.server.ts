export type Admin = { graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response> };
export async function graphql(admin: Admin, query: string, variables: Record<string, unknown> = {}) {
  const response = await admin.graphql(query, { variables });
  const body = await response.json();
  if (!response.ok || body.errors?.length) throw new Error(body.errors?.map((e: { message: string }) => e.message).join("; ") || "Shopify API request failed.");
  return body.data;
}
export function checkErrors(result: { userErrors?: { message: string }[] }) {
  if (result.userErrors?.length) throw new Error(result.userErrors.map(e => e.message).join("; "));
}
