import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  CircleAlert,
  Fuel,
  Hammer,
  Package,
  Users,
  Wallet,
} from "lucide-react";
import { HeroGraphic } from "@/components/hero-graphic";
import { LandingNav } from "@/components/landing-nav";
import { PublicBrand } from "@/components/public-brand";
import { PolicyLinks } from "@/components/policy-links";
import { LandingProductPreview } from "@/components/landing-product-preview";

export const metadata: Metadata = {
  title: "ConStat — Construction Operations Tracker",
};

const features = [
  [Fuel, "Machinery", "Track diesel and machine records."],
  [Users, "Workforce", "Record employees and labour."],
  [Package, "Materials", "Know what came in and what was used."],
  [Wallet, "Site Costs", "Track basic site expenses."],
  [Hammer, "Daily Work", "Record daily construction activity."],
  [CircleAlert, "Issues", "Report breakdowns and problems."],
] as const;

export default function Landing() {
  return (
    <div className="landing light-landing landing-page">
      <LandingNav />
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

        <LandingProductPreview />

        <section id="features" className="landing-section light-features">
          <div className="light-section-heading">
            <span className="eyebrow">WHAT CONSTAT TRACKS</span>
            <h2>Everything happening on site. One place.</h2>
          </div>
          <div className="light-feature-grid">
            {features.map(([Icon, title, copy]) => (
              <article key={title}>
                <div className="light-feature-icon-area" aria-hidden="true">
                  <span className="light-feature-icon-tile">
                    <Icon size={22} strokeWidth={1.6} />
                  </span>
                </div>
                <h3>{title}</h3>
                <p>{copy}</p>
              </article>
            ))}
            <div className="custom-tracking-note">
              <h3>Manage Tracking Metrics</h3>
              <p>
                Every site works differently. Add site-specific parameters and
                choose which numeric totals appear on your dashboard.
              </p>
            </div>
          </div>
        </section>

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
                <p>Set up your site and choose what to track.</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Record the day</h3>
                <p>Your team records resources, work, costs and issues.</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Review and act</h3>
                <p>See the complete picture and make informed decisions.</p>
              </div>
            </li>
          </ol>
          <p className="how-constat-outcome">
            Keep each project separate, verify progress and spot avoidable waste.
          </p>
        </section>

        <section className="contractor-line" aria-label="ConStat origin">
          <span className="eyebrow">WHY WE BUILT CONSTAT</span>
          <h2>Built by contractors, for contractors.</h2>
          <div className="contractor-line-copy">
            <p className="contractor-line-lead">
              From our own experience as contractors, we learned that trust
              matters—but site operations still need verification.
            </p>
            <p>
              ConStat turns daily records into accountability, helping prevent
              waste, misuse and unnecessary costs.
            </p>
            <strong>People can miss details. Numbers leave a record.</strong>
          </div>
        </section>

        <section
          className="landing-section start-now"
          aria-labelledby="start-now-title"
        >
          <div className="start-now-heading">
            <span className="eyebrow">GET STARTED</span>
            <h2 id="start-now-title">Start with the site you’re running today.</h2>
          </div>
          <div className="start-now-copy">
            <p>You don’t need the project’s entire history. Start by recording what happens today.</p>
            <Link href="/pricing" className="btn start-now-button">
              Start tracking your site
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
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
