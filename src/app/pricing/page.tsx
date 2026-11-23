import { billingCheckoutVisible, billingUiMode } from "@/lib/billing-mode";
import { SITE_MONTHLY_PRICE } from "@/lib/company-billing";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { LandingNav } from "@/components/landing-nav";
import { PublicBrand } from "@/components/public-brand";
import { PolicyLinks } from "@/components/policy-links";

export const metadata: Metadata = {
  title: "Pricing — ConStat",
  description: "Monthly per-site pricing for ConStat construction sites.",
};

const includedFeatures = [
  "Machinery, workforce and material tracking",
  "Work Log, Accounts and Site Operations",
  "Dashboard statistics and summaries",
  "Custom site-specific tracking parameters",
  "Super Admin and employee access",
] as const;

export default function PricingPage() {
  return (
    <div className="landing light-landing public-pricing-page">
      <LandingNav showPricingLink={false} />
      <main id="main-content">
        <section className="landing-section public-pricing-intro">
          <span className="eyebrow">PRICING</span>
          <h1>Simple pricing for every site.</h1>
          <p>One clear monthly price for each active construction site.</p>
        </section>

        <section
          className="landing-section public-pricing-plans-section"
          aria-label="ConStat pricing options"
        >
          <div className="public-pricing-plans single-plan">
            <article className="public-pricing-plan">
              <div className="public-pricing-summary">
                <h2>Early access price</h2>
                <div className="public-pricing-price">
                  <strong>{SITE_MONTHLY_PRICE}</strong>
                  <span>per site/month</span>
                </div>
                <p className="public-pricing-site">
                  There is no trial or site cap.
                </p>
                <Link href="/subscribe" className="btn btn-primary">
                  Set up your first site <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </div>
              <div className="public-pricing-benefits">
                <h3>Included with every site</h3>
                <ul>
                  {includedFeatures.map((feature) => (
                    <li key={feature}>
                      <Check size={16} aria-hidden="true" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          </div>
          <section
            className="public-pricing-value"
            aria-labelledby="pricing-value-title"
          >
            <h2 id="pricing-value-title">Still wondering if it’s worth it?</h2>
            <p>
              Wasted materials, idle machinery, and unchecked spending can
              quietly add up. ConStat helps you spot these gaps sooner, so you
              can act before losses start growing bigger.
            </p>
            <Link href="/subscribe" className="public-pricing-value-link">
              Set up your first site <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </section>
          <section
            className="public-pricing-billing"
            aria-labelledby="monthly-billing-title"
          >
            <h2 id="monthly-billing-title">How monthly billing works</h2>
            <div className="public-pricing-billing-grid">
              <div>
                <h3>One subscription per site</h3>
                <p>
                  Each paid site has its own monthly subscription and renewal
                  date. A new site starts its own {SITE_MONTHLY_PRICE} monthly subscription.
                </p>
              </div>
              <div>
                <h3>Set up your first site</h3>
                <p>
                  Enter your site details and complete the first monthly payment.
                  Then create your account with the same email, confirm it, and open your site.
                </p>
              </div>
              <div>
                <h3>Complete and renew your site</h3>
                <p>
                  Complete site in My Sites pauses billing and keeps your history
                  read-only. Renew before paid expiry to resume the same subscription
                  without another charge. <Link href="/policies/cancellation-refunds">Completion and renewal information</Link>.
                </p>
              </div>
            </div>
            {billingCheckoutVisible && billingUiMode === "test" && <p className="notice-message pricing-checkout-notice">
              Staging checkout uses Razorpay Test Mode. No real money is charged.
            </p>}
          </section>
        </section>
      </main>
      <footer className="landing-footer">
        <div className="landing-footer-content">
          <div className="landing-footer-top">
            <div className="landing-footer-brand">
              <PublicBrand />
              <p>Construction Operations Tracker</p>
            </div>
            <div className="landing-footer-links">
              <nav aria-label="Footer navigation">
                <Link href="/#features">Features</Link>
                <Link href="/login">Login</Link>
                <Link href="/signup">Register</Link>
              </nav>
              <nav aria-label="Policy navigation">
                <PolicyLinks />
              </nav>
            </div>
          </div>
          <div className="landing-footer-bottom">
            <small>© {new Date().getFullYear()} ConStat</small>
          </div>
        </div>
      </footer>
    </div>
  );
}
