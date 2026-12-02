import { billingCheckoutVisible, billingUiMode } from "@/lib/billing-mode";
import { SITE_MONTHLY_PRICE } from "@/lib/company-billing";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, Minus, Plus } from "lucide-react";
import { LandingNav } from "@/components/landing-nav";
import { PublicBrand } from "@/components/public-brand";
import { PolicyLinks } from "@/components/policy-links";

export const metadata: Metadata = {
  title: "Pricing — ConStat",
  description: "Monthly per-site pricing for ConStat construction sites.",
};

const includedFeatures = [
  "Machinery, workforce and materials",
  "Work Log, Accounts and Site Operations",
  "Dashboard statistics and summaries",
  "Custom tracking fields",
  "Team access and permissions",
] as const;

const billingQuestions = [
  {
    question: "Is there a free trial?",
    paragraphs: ["There is no free trial. New sites require a paid subscription."],
  },
  {
    question: "Can I add more sites?",
    paragraphs: ["Yes. Each additional site requires its own monthly subscription and has its own renewal date."],
  },
  {
    question: "What happens when I complete a site?",
    paragraphs: [
      "A company Super Admin can complete a site from My Sites. The site becomes read-only immediately and billing pauses. Records, attachments and paid dates are preserved. Completion does not issue a refund.",
    ],
  },
  {
    question: "How do cancellation and renewal work?",
    paragraphs: [
      "Previously cancelled subscriptions keep any remaining verified paid access.",
      "Renew a completed site before paid expiry to resume its original billing schedule without another charge. If the site stays completed through expiry, the paused subscription ends without charging for another cycle.",
      "After expiry, a verified payment reopens the site and starts a new billing cycle. The inactive gap is not charged.",
    ],
  },
] as const;

export default function PricingPage() {
  return (
    <div className="landing light-landing public-pricing-page">
      <LandingNav showPricingLink={false} />
      <main id="main-content" className="public-pricing-content">
        <section className="landing-section public-pricing-intro" aria-labelledby="pricing-title">
          <span className="eyebrow">PRICING</span>
          <h1 id="pricing-title">Simple pricing for every site.</h1>
          <p>One clear monthly price for each construction site.</p>
        </section>

        <div className="landing-section public-pricing-plans-section">
          <section className="public-pricing-plan" aria-labelledby="pricing-plan-title">
            <div className="public-pricing-summary">
              <h2 id="pricing-plan-title">Early access</h2>
              <p className="public-pricing-price">
                <strong>{SITE_MONTHLY_PRICE}</strong>{" "}
                <span>per site/month</span>
              </p>
              <p className="public-pricing-site">Each site is billed separately.</p>
              <Link href="/subscribe" className="btn btn-primary">
                Set up your first site <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <p className="public-pricing-next-step">Next: enter your site details.</p>
              {billingCheckoutVisible && billingUiMode === "test" && (
                <p className="pricing-checkout-notice">Staging checkout · Test payments only</p>
              )}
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
          </section>
          <section
            className="public-pricing-value"
            aria-labelledby="pricing-value-title"
          >
            <div>
              <h2 id="pricing-value-title">Still wondering if it’s worth it?</h2>
              <p>Spot gaps in materials, machinery and spending while you can still act on them.</p>
            </div>
            <Link href="/subscribe" className="btn btn-primary">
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
                <p>Each site has its own monthly subscription and renewal date.</p>
              </div>
              <div>
                <h3>Set up your first site</h3>
                <p>
                  Enter your site details and complete payment. Then create and confirm your account with the same email.
                </p>
              </div>
              <div>
                <h3>Complete and renew</h3>
                <p>Completing a site pauses billing and makes it read-only. Renewal options depend on your paid expiry date.</p>
              </div>
            </div>
            <p className="public-pricing-policy">
              <Link href="/policies/cancellation-refunds">Completion and renewal details</Link>
            </p>
          </section>
          <section className="public-pricing-faq" aria-labelledby="pricing-faq-title">
            <h2 id="pricing-faq-title">A few things to know</h2>
            {billingQuestions.map(({ question, paragraphs }) => (
              <details key={question} name="pricing-faq">
                <summary>
                  <span>{question}</span>
                  <Plus size={16} className="public-pricing-faq-expand" aria-hidden="true" />
                  <Minus size={16} className="public-pricing-faq-collapse" aria-hidden="true" />
                </summary>
                <div className="public-pricing-faq-answer">
                  {paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
                </div>
              </details>
            ))}
          </section>
        </div>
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
