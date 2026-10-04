import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  ArrowRight,
  Check,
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
import { demoAccounts } from "@/lib/auth-seed";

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

const sampleDashboardStats = [
  [Fuel, "Diesel filled", "184 L", "Sample day"],
  [Users, "Total workforce", "42", "11 technical · 31 labour"],
  [Hammer, "Work activities", "8", "5 completed · 3 ongoing"],
  [CircleAlert, "Open site issues", "2", "1 high priority"],
] as const;

export default async function Landing() {
  const hostname = (await headers()).get("host")?.split(":")[0].toLowerCase();
  const showDemo =
    demoAccounts.length > 0 &&
    (hostname === "constat-staging-app.vercel.app" ||
      (process.env.NODE_ENV === "development" &&
        (hostname === "localhost" || hostname === "127.0.0.1")));

  return (
    <div className="landing light-landing">
      <LandingNav />
      <main id="main-content">
        <section className="light-hero">
          <div className="light-hero-copy">
            <h1>
              Construction tracking, <span>made simple.</span>
            </h1>
            <p>Your team records the day. Management sees the complete picture.</p>
            <p className="light-hero-statement">
              Track resources. Verify work. Control costs.
            </p>
            <Link href="/signup" className="btn btn-primary light-hero-button">
              Start tracking your site
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          <HeroGraphic priority />
        </section>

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
              <h3>Custom Tracking</h3>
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
                <p>
                  Set up the project and choose the metrics and parameters to be
                  tracked for the site.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Record the day</h3>
                <p>
                  Your site team records resource use, labour, machinery,
                  materials, work completed, costs and issues.
                </p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Review and act</h3>
                <p>
                  Management sees the numbers on the dashboard, verifies site
                  activity and identifies waste or unnecessary costs.
                </p>
              </div>
            </li>
          </ol>
        </section>

        <section
          className="landing-section sample-dashboard-section"
          aria-labelledby="sample-dashboard-title"
        >
          <div className="sample-dashboard-intro">
            <div>
              <span className="eyebrow">PRODUCT PREVIEW</span>
              <h2 id="sample-dashboard-title">Sample dashboard</h2>
            </div>
            <p>
              A small preview of the site overview available after login.
              Fictional sample figures — not live site data.
            </p>
          </div>

          <div className="sample-dashboard-frame">
            <header className="sample-dashboard-bar">
              <div>
                <span>SITE OVERVIEW</span>
                <strong>Sample project</strong>
              </div>
              <span className="sample-dashboard-status">SAMPLE DATA</span>
            </header>

            <div className="sample-dashboard-stats">
              {sampleDashboardStats.map(([Icon, label, value, detail]) => (
                <article key={label}>
                  <div>
                    <span>{label}</span>
                    <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <strong>{value}</strong>
                  <small>{detail}</small>
                </article>
              ))}
            </div>

            <div className="sample-dashboard-details">
              <section aria-label="Sample material stock">
                <header>
                  <h3>Materials at a glance</h3>
                  <span>Sample stock</span>
                </header>
                <dl>
                  <div>
                    <dt>Cement</dt>
                    <dd>146 bags</dd>
                  </div>
                  <div>
                    <dt>Steel</dt>
                    <dd>18.4 tonnes</dd>
                  </div>
                  <div>
                    <dt>Sand</dt>
                    <dd>62 m³</dd>
                  </div>
                </dl>
              </section>

              <section aria-label="Sample site activity">
                <header>
                  <h3>Site activity</h3>
                  <span>Sample day</span>
                </header>
                <dl>
                  <div>
                    <dt>Equipment used</dt>
                    <dd>6 items</dd>
                  </div>
                  <div>
                    <dt>Technical attendance</dt>
                    <dd>11 of 12</dd>
                  </div>
                  <div>
                    <dt>Site expenses</dt>
                    <dd>₹28,600</dd>
                  </div>
                </dl>
              </section>
            </div>
          </div>
        </section>

        <section className="landing-section light-benefits">
          <div className="light-benefits-copy">
            <span className="eyebrow">WHY CONSTAT</span>
            <h2>A new standard for construction tracking.</h2>
            <div className="light-benefits-body">
              <p>
                ConStat gives every site a structured digital record—whether
                tracking begins here or moves from registers and scattered
                sheets.
              </p>
              <p>
                It brings work, resources, costs and issues into one place, then
                turns daily entries into useful statistics and insights that are
                difficult to uncover on paper.
              </p>
            </div>
          </div>
          <ul>
            {[
              "Know what happened on site today",
              "Track site costs and resource usage",
              "See each project separately",
              "Verify progress and identify waste",
            ].map((item) => (
              <li key={item}>
                <Check size={17} />
                {item}
              </li>
            ))}
          </ul>
          <strong className="light-benefits-closing">
            <span>Better records.</span>{" "}
            <span>Clearer decisions.</span>{" "}
            <span>Greater accountability.</span>
          </strong>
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

        {showDemo && (
          <section
            className="landing-section try-constat"
            aria-labelledby="try-constat-title"
          >
            <div className="try-constat-copy">
              <h2 id="try-constat-title">Try ConStat</h2>
              <p>Explore the product using either of the existing test accounts.</p>
              <Link href="/login" className="btn btn-primary">
                Go to login <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>
            <details className="explore-demo">
              <summary>Test credentials</summary>
              <div className="explore-demo-content">
                <div className="explore-demo-accounts">
                  {demoAccounts.map((account) => (
                    <article key={account.id}>
                      <strong>
                        {account.role === "super_admin" ? "Super Admin" : "Employee"}
                      </strong>
                      <span>{account.email}</span>
                      <code>{account.password}</code>
                    </article>
                  ))}
                </div>
              </div>
            </details>
          </section>
        )}

        <section
          className="landing-section start-now"
          aria-labelledby="start-now-title"
        >
          <div className="start-now-heading">
            <span className="eyebrow">WHY START NOW</span>
            <h2 id="start-now-title">
              Because the site you run today is already generating work and costs.
            </h2>
          </div>
          <div className="start-now-copy">
            <p>
              Waiting for the next site means another day without a clear view
              of this one. Start tracking today’s work and costs while you can
              still act on them.
            </p>
            <p>
              You don’t need a complete history to begin. Record what happens
              today and build a clearer picture from here.
            </p>
            <Link href="/signup" className="btn start-now-button">
              Start with your current site
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </main>
      <footer className="landing-footer">
        <div>
          <PublicBrand />
          <p>Construction Operations Tracker</p>
        </div>
        <nav aria-label="Footer navigation">
          <a href="#features">Features</a>
          <Link href="/login">Login</Link>
          <Link href="/signup">Register</Link>
        </nav>
        <small>© {new Date().getFullYear()} ConStat</small>
        <nav aria-label="Policy navigation"><PolicyLinks /></nav>
      </footer>
    </div>
  );
}
