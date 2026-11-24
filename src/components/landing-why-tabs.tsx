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
          panels: styles.surface,
          panel: styles.panel,
        }}
        items={[
          {
            id: "why-constat",
            label: "Why ConStat",
            content: (
              <>
                <div>
                  <span className="eyebrow">WHY CONSTAT</span>
                  <h2>A new standard for construction tracking.</h2>
                  <p>
                    Bring daily records of work, resources and expenses into one place.
                    Review activity and see each project separately.
                  </p>
                </div>
                <ul className={styles.checklist}>
                  {[
                    "Know what happened on site today",
                    "Track resource usage and expenses",
                    "Review each project separately",
                    "Make decisions from recorded activity",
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
                <div>
                  <span className="eyebrow">WHY WE BUILT CONSTAT</span>
                  <h2>Built by contractors, for contractors.</h2>
                </div>
                <p>
                  From our own experience as contractors, we learned that trust matters—and site
                  operations still need clear records. ConStat brings that practical experience
                  into everyday tracking.
                </p>
              </>
            ),
          },
          {
            id: "why-start-now",
            label: "Why start now",
            content: (
              <>
                <div>
                  <span className="eyebrow">WHY START NOW</span>
                  <h2>Start with the site you’re running today.</h2>
                </div>
                <div>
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
              </>
            ),
          },
        ]}
      />
    </section>
  );
}
