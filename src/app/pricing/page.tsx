import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { LandingNav } from "@/components/landing-nav";
import { PublicBrand } from "@/components/public-brand";

export const metadata: Metadata = {
  title: "Pricing — ConStat",
  description: "Monthly company pricing for ConStat construction sites.",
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
            One monthly company plan and one shared renewal date for the sites
            you choose to activate.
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
                <span>per month for the first site</span>
              </div>
              <p className="public-pricing-site">
                ₹2,599 per month for each additional active site. Both prices
                include GST; there is no trial or site cap.
              </p>
              <p className="public-pricing-site">
                A site added mid-cycle costs ₹2,599 immediately, then joins the
                company’s next monthly renewal under the planned billing flow.
              </p>
              <p className="public-pricing-site">
                Billing checkout is not yet available; registration does not charge you.
              </p>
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
        </nav>
        <small>© {new Date().getFullYear()} ConStat</small>
      </footer>
    </div>
  );
}
