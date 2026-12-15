import { Form } from "react-router";
import "./giftora-login.css";

type GiftoraLoginProps = { shopError?: string; action?: string };

export function GiftoraLogin({ shopError, action }: GiftoraLoginProps) {
  return (
    <main className="giftora-login">
      <section className="giftora-login-story" aria-labelledby="giftora-login-title">
        <img
          src="/images/giftora-login-bg.png"
          alt="Giftora luxury packaging"
          className="giftora-login-bg"
        />
        <div className="giftora-login-vignette" aria-hidden="true" />

        <a className="giftora-wordmark" href="/" aria-label="Giftora home">
          <span className="giftora-mark" aria-hidden="true">
            <span />
          </span>
          <span>
            <strong>Giftora</strong>
            <small>THE ART OF GIVING</small>
          </span>
        </a>

        <div className="giftora-login-copy">
          <p className="giftora-kicker">A MORE THOUGHTFUL WAY TO GIVE</p>
          <h1 id="giftora-login-title">
            Make every order
            <br />
            <em>a memorable gift.</em>
          </h1>
          <p className="giftora-login-intro">
            Create a thoughtful gifting experience your customers will remember,
            from the first thoughtful pick to the final ribbon.
          </p>
        </div>

        <div className="giftora-login-benefits">
          <div>
            <span className="giftora-benefit-icon" aria-hidden="true">✦</span>
            <p>
              <strong>Thoughtful by design</strong>
              <small>Personal gifts, beautifully brought together.</small>
            </p>
          </div>
          <div>
            <span className="giftora-benefit-icon" aria-hidden="true">↪</span>
            <p>
              <strong>Seamlessly in your store</strong>
              <small>A polished gifting moment at checkout.</small>
            </p>
          </div>
          <div>
            <span className="giftora-benefit-icon" aria-hidden="true">♡</span>
            <p>
              <strong>Made to feel personal</strong>
              <small>Let every customer create their own story.</small>
            </p>
          </div>
        </div>
      </section>

      <section className="giftora-login-panel" aria-labelledby="giftora-login-form-title">
        <div className="giftora-login-card">
          <div className="giftora-login-emblem" aria-hidden="true">
            <span className="giftora-mark">
              <span />
            </span>
          </div>
          <p className="giftora-card-eyebrow">YOUR GIFTING STUDIO</p>
          <h2 id="giftora-login-form-title">Welcome Back</h2>
          <p className="giftora-login-card-copy">
            Sign in with your Shopify store to continue.
          </p>

          <Form method="post" action={action} className="giftora-login-form">
            <label htmlFor="giftora-shop">Shop domain</label>
            <div className={`giftora-shop-field${shopError ? " has-error" : ""}`}>
              <span aria-hidden="true" className="giftora-shop-icon">⌂</span>
              <input
                id="giftora-shop"
                type="text"
                name="shop"
                placeholder="your-store.myshopify.com"
                autoComplete="url"
                required
                aria-invalid={Boolean(shopError)}
                aria-describedby={
                  shopError ? "giftora-shop-help giftora-shop-error" : "giftora-shop-help"
                }
              />
            </div>
            {shopError ? (
              <p className="giftora-login-error" id="giftora-shop-error" role="alert">
                {shopError}
              </p>
            ) : null}
            <p className="giftora-login-help" id="giftora-shop-help">
              Enter your Shopify store domain to securely continue.
            </p>
            <button className="giftora-login-submit" type="submit">
              Continue to Shopify <span aria-hidden="true">→</span>
            </button>
          </Form>

          <div className="giftora-login-divider">
            <span>SECURE STORE ACCESS</span>
          </div>
          <p className="giftora-login-security">
            <span aria-hidden="true">🛡</span> Your store connection is protected by Shopify.
          </p>
          <p className="giftora-login-support">
            Need a hand? Contact your Shopify app administrator.
          </p>
        </div>

        <footer className="giftora-login-footer">
          <span>© {new Date().getFullYear()} Giftora</span>
          <span>💛 Made for moments that matter</span>
        </footer>
      </section>
    </main>
  );
}
