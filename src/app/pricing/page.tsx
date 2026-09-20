import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { LandingNav } from "@/components/landing-nav";
import { PublicBrand } from "@/components/public-brand";

export const metadata: Metadata = {
  title: "Pricing — ConStat",
  description: "Monthly and yearly pricing for one ConStat construction site.",
};

const includedFeatures = [
  "Machinery, workforce and material tracking",
  "Daily work, site costs and issue records",
  "Dashboard statistics and summaries",
  "Custom site-specific tracking parameters",
  "Super Admin and employee access",
] as const;

const plans = [
  {
    name: "Monthly",
    price: "₹2,999",
    billing: "per month",
    site: "For 1 construction site",
    savings: "",
  },
  {
    name: "Yearly",
    price: "₹25,999",
    billing: "per year",
    site: "For 1 construction site",
    savings: "Save ₹9,989 compared with monthly billing.",
  },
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
            Choose monthly or yearly access to track and understand the
            operations of one construction site.
          </p>
        </section>

        <section
          className="landing-section public-pricing-plans-section"
          aria-label="ConStat pricing options"
        >
          <div className="public-pricing-plans">
            {plans.map((plan) => (
              <article className="public-pricing-plan" key={plan.name}>
                <h2>{plan.name}</h2>
                <div className="public-pricing-price">
                  <strong>{plan.price}</strong>
                  <span>{plan.billing}</span>
                </div>
                <p className="public-pricing-site">{plan.site}</p>
                {plan.savings && (
                  <p className="public-pricing-savings">{plan.savings}</p>
                )}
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
            ))}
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
