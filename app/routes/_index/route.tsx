import type { LoaderFunctionArgs } from "react-router";
import { redirect, Form } from "react-router";
import styles from "./styles.module.css";
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.searchParams.get("shop")) throw redirect(`/app?${url.searchParams.toString()}`);
  return null;
};
export default function Home() {
  return <main className={styles.index}><div className={styles.content}>
    <h1 className={styles.heading}>Giftora</h1>
    <p className={styles.text}>Thoughtful gifts, built one pick at a time.</p>
    <Form className={styles.form} method="post" action="/auth/login">
      <label className={styles.label}><span>Shop domain</span><input className={styles.input} type="text" name="shop" required autoComplete="url" /><span>your-store.myshopify.com</span></label>
      <button className={styles.button} type="submit">Open Giftora</button>
    </Form>
    <ul className={styles.list}>
      <li><strong>Shop and collect.</strong> Add gifts while browsing your favourite products.</li>
      <li><strong>Make it personal.</strong> Choose a size and write a thoughtful card.</li>
      <li><strong>One beautiful box.</strong> Keep the full gift list together in the order.</li>
    </ul>
  </div></main>;
}
