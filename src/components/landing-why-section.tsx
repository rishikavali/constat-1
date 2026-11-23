import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { LandingTabs } from "./landing-tabs";
import styles from "./landing-why-section.module.css";

const benefits = [
  "Know what happened on site today",
  "Track site costs and resource usage",
  "See each project separately",
  "Verify progress and identify waste",
];

export function LandingWhySection() {
  return (
    <section className={`landing-section ${styles.section}`} aria-label="About ConStat">
      <LandingTabs
        label="Why ConStat"
        classes={{
          tabs: styles.tabs,
          tab: `${styles.tab} landing-action`,
          panels: styles.panels,
          panel: styles.panel,
        }}
        items={[
          {
            id: "why-constat",
            label: "Why ConStat",
            content: (
              <>
                <h2>A new standard for construction tracking.</h2>
                <div className={styles.copy}>
                  <p className="landing-copy">
                    ConStat gives every site a structured digital record—whether
                    tracking begins here or moves from registers and scattered sheets.
                  </p>
                  <p className="landing-copy">
                    It brings work, resources, costs and issues into one place, then
                    turns daily entries into useful statistics and insights that are
                    difficult to uncover on paper.
                  </p>
                  <ul className={`${styles.benefits} landing-supporting-copy`}>
                    {benefits.map(benefit => (
                      <li key={benefit}><Check size={17} aria-hidden="true" />{benefit}</li>
                    ))}
                  </ul>
                  <p className="landing-supporting-copy">
                    <strong>Better records. Clearer decisions. Greater accountability.</strong>
                  </p>
                </div>
              </>
            ),
          },
          {
            id: "why-we-built-constat",
            label: "Why we built ConStat",
            content: (
              <>
                <h2>Built by contractors, for contractors.</h2>
                <div className={styles.copy}>
                  <p className="landing-copy">
                    From our own experience as contractors, we learned that trust
                    matters—but site operations still need verification.
                  </p>
                  <p className="landing-copy">
                    ConStat turns daily records into accountability, helping prevent
                    waste, misuse and unnecessary costs.
                  </p>
                  <p className="landing-supporting-copy">
                    <strong>People can miss details. Numbers leave a record.</strong>
                  </p>
                </div>
              </>
            ),
          },
          {
            id: "why-start-now",
            label: "Why start now",
            content: (
              <>
                <h2>Because the site you run today is already generating work and costs.</h2>
                <div className={styles.copy}>
                  <p className="landing-copy">
                    Waiting for the next site means another day without a clear view
                    of this one. Start tracking today’s work and costs while you can
                    still act on them.
                  </p>
                  <p className="landing-copy">
                    You don’t need a complete history to begin. Record what happens
                    today and build a clearer picture from here.
                  </p>
                  <Link href="/pricing" className={`btn ${styles.action}`}>
                    Start with your current site <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                </div>
              </>
            ),
          },
        ]}
      />
    </section>
  );
}
