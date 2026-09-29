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
  "Daily work, site costs and issue records",
  "Dashboard statistics and summaries",
  "Custom site-specific tracking parameters",
  "Super Admin and employee access",
] as const;

export default function PricingPage() {
  return (
    <div className="landing light-landing public-pricing-page">
      <LandingNav />
      <main id="main-content">
        <section className="landing-section public-pricing-intro">
          <span className="eyebrow">PRICING</span>
          <h1>Simple pricing for every site.</h1>
          <p>
            Each paid site has its own monthly subscription and renewal date.
          </p>
        </section>

        <section
          className="landing-section public-pricing-plans-section"
          aria-label="ConStat pricing options"
        >
          <div className="public-pricing-plans single-plan">
            <article className="public-pricing-plan">
              <h2>Monthly</h2>
              <div className="public-pricing-price">
                <strong>₹2,999</strong>
                <span>per site, per month</span>
              </div>
              <p className="public-pricing-site">
                Every active site is ₹2,999 per month, including GST. There is
                no trial or site cap.
              </p>
              <p className="public-pricing-site">
                A new site starts its own ₹2,999 monthly subscription. Access begins
                only after its first captured payment and paid invoice are verified.
              </p>
              <p className="public-pricing-site">
                Only Test Mode checkout is available on staging. Registration does not charge you. Live billing is not enabled.
              </p>
              <p className="public-pricing-site">Cancel future renewals through Site subscriptions. Verified paid access continues through the paid period. <Link href="/policies/cancellation-refunds">Cancellation and refund information</Link>.</p>
              <ul>
                {includedFeatures.map((feature) => (
                  <li key={feature}>
                    <Check size={16} aria-hidden="true" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <Link href="/signup" className="btn btn-primary">
                Register <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </article>
          </div>
        </section>
      </main>
      <footer className="landing-footer">
        <div>
          <PublicBrand />
          <p>Construction Operations Tracker</p>
        </div>
        <nav aria-label="Footer navigation">
          <Link href="/#features">Features</Link>
          <Link href="/login">Login</Link>
          <Link href="/signup">Register</Link>
          <PolicyLinks />
        </nav>
        <small>© {new Date().getFullYear()} ConStat</small>
      </footer>
    </div>
  );
}
