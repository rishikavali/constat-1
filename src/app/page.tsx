import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HeroGraphic } from "@/components/hero-graphic";
import { LandingFeatureExplorer } from "@/components/landing-feature-explorer";
import { LandingNav } from "@/components/landing-nav";
import { LandingWhySection } from "@/components/landing-why-section";
import { PublicBrand } from "@/components/public-brand";
import { PolicyLinks } from "@/components/policy-links";

export const metadata: Metadata = {
  title: "ConStat — Construction Operations Tracker",
};

export default function Landing() {
  return (
    <div className="landing light-landing landing-page">
      <LandingNav pricingAccent />
      <main id="main-content">
        <section className="light-hero">
          <div className="light-hero-copy">
            <h1>
              Monitor your sites,
              <br />
              <span>from here.</span>
            </h1>
            <p className="landing-copy">Your team records the day. Management sees the complete picture.</p>
            <p className="light-hero-statement landing-supporting-copy">
              Track resources. Verify work. Control costs.
            </p>
            <div className="light-hero-actions">
              <Link href="/pricing" className="btn btn-primary light-hero-button">
                Start tracking your site
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <Link href="/demo-login" className="btn light-hero-demo-button">
                Explore demo
              </Link>
            </div>
          </div>
          <HeroGraphic priority />
        </section>

        <LandingFeatureExplorer />

        <section
          className="landing-section how-constat"
          aria-labelledby="how-constat-title"
        >
          <div className="light-section-heading">
            <span className="eyebrow">HOW CONSTAT WORKS</span>
            <h2 id="how-constat-title">From the site to the dashboard.</h2>
          </div>
          <ol className="how-constat-steps">
            <li>
              <span>01</span>
              <div>
                <h3>Create the project</h3>
                <p className="landing-supporting-copy">
                  Set up the project and choose the metrics and parameters to be
                  tracked for the site.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Record the day</h3>
                <p className="landing-supporting-copy">
                  Your site team records resource use, labour, machinery,
                  materials, work completed, costs and issues.
                </p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Review and act</h3>
                <p className="landing-supporting-copy">
                  Management sees the numbers on the dashboard, verifies site
                  activity and identifies waste or unnecessary costs.
                </p>
              </div>
            </li>
          </ol>
        </section>

        <LandingWhySection />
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
                <a href="#features">Features</a>
                <Link href="/login">Login</Link>
                <Link href="/signup">Register</Link>
              </nav>
              <nav aria-label="Policy navigation"><PolicyLinks /></nav>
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
