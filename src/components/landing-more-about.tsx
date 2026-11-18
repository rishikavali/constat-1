"use client";

import { useState } from "react";
import { Check } from "lucide-react";

type Section = "why" | "origin" | "now";

const sections: { id: Section; label: string }[] = [
  { id: "why", label: "Why ConStat" },
  { id: "origin", label: "Why we built ConStat" },
  { id: "now", label: "Why start now" },
];

export function LandingMoreAbout() {
  const [active, setActive] = useState<Section | null>(null);

  return (
    <section className="landing-section landing-more-about" aria-labelledby="more-about-title">
      <span className="eyebrow" id="more-about-title">More about ConStat</span>
      <div className="landing-more-about-options">
        {sections.map(({ id, label }) => (
          <button
            key={id}
            id={`more-about-${id}`}
            type="button"
            className={active === id ? "is-active" : undefined}
            aria-expanded={active === id}
            aria-controls={active === id ? "more-about-content" : undefined}
            onClick={() => setActive((current) => current === id ? null : id)}
          >
            <span>{label}</span>
            <span aria-hidden="true">{active === id ? "−" : "+"}</span>
          </button>
        ))}
      </div>

      {active && (
        <div id="more-about-content" className="landing-more-about-content" role="region" aria-labelledby={`more-about-${active}`}>
          {active === "why" && <div className="light-benefits">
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
                  <Check size={17} aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            <strong className="light-benefits-closing">
              <span>Better records.</span>{" "}
              <span>Clearer decisions.</span>{" "}
              <span>Greater accountability.</span>
            </strong>
          </div>}

          {active === "origin" && <div className="contractor-line">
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
          </div>}

          {active === "now" && <div className="start-now" aria-labelledby="start-now-title">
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
            </div>
          </div>}
        </div>
      )}
    </section>
  );
}
