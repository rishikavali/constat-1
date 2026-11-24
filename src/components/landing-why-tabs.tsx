import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { SITE_MONTHLY_PRICE_LABEL } from "@/lib/company-billing";
import { LandingTabs } from "./landing-tabs";
import styles from "./landing-why-tabs.module.css";

export function LandingWhyTabs() {
  return (
    <section className={`landing-section ${styles.section}`} aria-label="About ConStat">
      <LandingTabs
        label="Why ConStat"
        classes={{
          root: styles.layout,
          tabs: styles.tabs,
          panels: styles.card,
          panel: styles.panel,
        }}
        items={[
          {
            id: "why-constat",
            label: "Why ConStat",
            content: (
              <>
                <div>
                  <h2>A new standard for construction tracking.</h2>
                  <p>
                    ConStat gives every site a structured digital record—whether tracking begins here or
                    moves from registers and scattered sheets.
                  </p>
                  <p>
                    It brings work, resources, costs and issues into one place, then turns daily entries into
                    useful statistics and insights that are difficult to uncover on paper.
                  </p>
                </div>
                <ul className={styles.checklist}>
                  {[
                    "Know what happened on site today",
                    "Track site costs and resource usage",
                    "See each project separately",
                    "Verify progress and identify waste",
                  ].map(item => (
                    <li key={item}>
                      <Check size={17} aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              </>
            ),
          },
          {
            id: "why-we-built-constat",
            label: "Why we built ConStat",
            content: (
              <>
                <h2>Built by contractors, for<br /> contractors.</h2>
                <div className={styles.contractorCopy}>
                  <p>
                    From our own experience as contractors, we learned that trust matters—but site operations
                    still need verification.
                  </p>
                  <p>
                    ConStat turns daily records into accountability, helping prevent waste, misuse and
                    unnecessary costs.
                  </p>
                  <p className={styles.closingStatement}>People can miss details. Numbers leave a record.</p>
                </div>
              </>
            ),
          },
          {
            id: "why-start-now",
            label: "Why start now",
            content: (
              <>
                <h2>Start with the site you’re<br /> running today.</h2>
                <div className={styles.startNowCopy}>
                  <p>
                    Waiting for the next site means another day without a clear view of this one. Start
                    tracking today’s work and costs while you can still act on them.
                  </p>
                  <p>
                    You don’t need a complete history to begin. Record what happens
                    today and build a clearer picture from here.
                  </p>
                  <Link href="/pricing" className={`btn ${styles.signup}`}>
                    Start tracking your site
                    <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                  <small className={styles.price}>Early access · {SITE_MONTHLY_PRICE_LABEL}</small>
                </div>
              </>
            ),
          },
        ]}
      />
    </section>
  );
}
