import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { GiftoraLogin } from "../../components/giftora-login";
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.searchParams.get("shop")) throw redirect(`/app?${url.searchParams.toString()}`);
  return null;
};
export default function Home() {
  return <GiftoraLogin action="/auth/login" />;
}
