import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { HeroGraphic } from "@/components/hero-graphic";
import { LandingFeatureExplorer } from "@/components/landing-feature-explorer";
import { LandingNav } from "@/components/landing-nav";
import { PublicBrand } from "@/components/public-brand";
import { PolicyLinks } from "@/components/policy-links";
import { SITE_MONTHLY_PRICE_LABEL } from "@/lib/company-billing";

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
            <p>Your team records the day. Management sees the complete picture.</p>
            <p className="light-hero-statement">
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
                <h3>Create your site</h3>
                <p>Choose what you want to track.</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Record the day</h3>
                <p>Your team enters daily activity.</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Review and act</h3>
                <p>See work, resource usage and expenses.</p>
              </div>
            </li>
          </ol>
        </section>

        <section className="landing-section light-benefits" aria-labelledby="why-constat-title">
          <div className="light-benefits-copy">
            <span className="eyebrow">WHY CONSTAT</span>
            <h2 id="why-constat-title">A new standard for construction tracking.</h2>
            <div className="light-benefits-body">
              <p>
                Bring daily records of work, resources and expenses into one place.
                Review activity and see each project separately.
              </p>
            </div>
          </div>
          <ul>
            {[
              "Know what happened on site today",
              "Track resource usage and expenses",
              "Review each project separately",
              "Make decisions from recorded activity",
            ].map((item) => (
              <li key={item}>
                <Check size={17} aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </section>

        <section className="contractor-line" aria-labelledby="why-built-constat-title">
          <div>
            <span className="eyebrow">WHY WE BUILT CONSTAT</span>
            <h2 id="why-built-constat-title">Built by contractors, for contractors.</h2>
          </div>
          <p className="contractor-line-copy">
            From our own experience as contractors, we learned that trust matters—and site
            operations still need clear records. ConStat brings that practical experience
            into everyday tracking.
          </p>
        </section>

        <section
          className="landing-section start-now"
          aria-labelledby="start-now-title"
        >
          <div className="start-now-heading">
            <span className="eyebrow">WHY START NOW</span>
            <h2 id="start-now-title">Start with the site you’re running today.</h2>
          </div>
          <div className="start-now-copy">
            <p>
              You don’t need a complete history to begin. Record what happens
              today and build a clearer picture from here.
            </p>
            <Link href="/pricing" className="btn start-now-button">
              Start tracking your site
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <small className="start-now-price">Early access · {SITE_MONTHLY_PRICE_LABEL}</small>
          </div>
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
