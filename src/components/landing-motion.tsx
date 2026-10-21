"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import styles from "./landing-motion.module.css";

type MotionMode = "playing" | "paused" | "reduced";
type ArtworkKind = "machinery" | "workforce" | "materials" | "costs" | "work" | "issues";

const trackingCards: ReadonlyArray<{ kind: ArtworkKind; title: string; description: string }> = [
  { kind: "machinery", title: "Machinery", description: "Track diesel and machine records." },
  { kind: "workforce", title: "Workforce", description: "Record employees and labour." },
  { kind: "materials", title: "Materials", description: "Know what came in and what was used." },
  { kind: "costs", title: "Site Costs", description: "Track basic site expenses." },
  { kind: "work", title: "Daily Work", description: "Record daily construction activity." },
  { kind: "issues", title: "Issues", description: "Report breakdowns and problems." },
];

const workflowSamples = [
  { material: "Concrete", activity: "Foundation pour", amount: "42 m³", block: "Block A" },
  { material: "Steel", activity: "Reinforcement fixing", amount: "8.4 t", block: "Block B" },
  { material: "Earthwork", activity: "Foundation excavation", amount: "320 m³", block: "Block C" },
] as const;

function SampleSymbol({ kind }: { kind: "Concrete" | "Steel" | "Earthwork" }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {kind === "Concrete" ? <path d="m20 4 13 7.5v17L20 36 7 28.5v-17L20 4Zm0 15 13-7.5M20 19 7 11.5M20 19v17" /> : null}
      {kind === "Steel" ? <path d="M8 9v25M14 7v25M8 12l25-8M8 22l25-8M8 32l25-8" /> : null}
      {kind === "Earthwork" ? <path d="m5 12 8-8 8 8 8-8 6 6M5 22l8-8 8 8 8-8 6 6M5 32l8-8 8 8 8-8 6 6" /> : null}
    </svg>
  );
}

function useVisibleMotion() {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [pageVisible, setPageVisible] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onPreference = () => setReduced(preference.matches);
    const onVisibility = () => setPageVisible(!document.hidden);
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.05 },
    );
    observer.observe(element);
    onPreference();
    onVisibility();
    preference.addEventListener("change", onPreference);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      preference.removeEventListener("change", onPreference);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const mode: MotionMode = reduced ? "reduced" : inView && pageVisible && !paused ? "playing" : "paused";
  return { ref, mode, paused, reduced, toggle: () => setPaused((current) => !current) };
}

function MotionToggle({
  label,
  paused,
  reduced,
  onClick,
}: {
  label: string;
  paused: boolean;
  reduced: boolean;
  onClick: () => void;
}) {
  const action = reduced ? "Animation disabled by reduced motion preference" : (paused ? "Play " : "Pause ") + label;
  return (
    <button
      className={styles.motionToggle}
      type="button"
      onClick={onClick}
      disabled={reduced}
      aria-label={action}
      title={action}
    >
      {paused && !reduced ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
      <span>{paused && !reduced ? "Play" : "Pause"}</span>
    </button>
  );
}

function TrackingArtwork({ kind }: { kind: ArtworkKind }) {
  const common = { className: styles.artSvg, viewBox: "0 0 80 80", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const, focusable: false as const };

  if (kind === "machinery") return (
    <svg {...common}>
      <rect x="20" y="16" width="32" height="49" rx="3" fill="#f9f9f9" />
      <rect x="25" y="21" width="22" height="19" rx="2" fill="#fff" />
      <path d="M27 35a9 9 0 0 1 18 0" />
      <path className={styles.gaugeNeedle} d="M36 35l6-6" />
      <circle cx="36" cy="35" r="1.8" fill="#222" stroke="none" />
      <path d="M52 22h4l4 7v25c0 4-3 7-7 7h-1M25 51h22M25 57h13" />
      <path d="M56 23l4-3" />
      <circle className={styles.fuelOne} cx="56" cy="40" r="1.8" fill="#777" stroke="none" />
      <circle className={styles.fuelTwo} cx="56" cy="47" r="1.8" fill="#777" stroke="none" />
      <path d="M16 65h44" />
    </svg>
  );
  if (kind === "workforce") return (
    <svg {...common}>
      <path d="M12 63h56" />
      <circle cx="23" cy="29" r="6" fill="#ededed" />
      <circle cx="40" cy="25" r="6" fill="#ededed" />
      <circle cx="57" cy="29" r="6" fill="#ededed" />
      <path d="M13 50c1-7 5-11 10-11s9 4 10 11v10H13zM30 47c1-8 5-12 10-12s9 4 10 12v13H30zM47 50c1-7 5-11 10-11s9 4 10 11v10H47z" fill="#f8f8f8" />
      <path className={styles.attendanceOne} d="M17 53l3 3 6-7" />
      <path className={styles.attendanceTwo} d="M34 51l3 3 6-7" />
      <path className={styles.attendanceThree} d="M51 53l3 3 6-7" />
    </svg>
  );
  if (kind === "materials") return (
    <svg {...common}>
      <path d="M11 65h58M16 59h42" />
      <g className={styles.materialOne}><rect x="17" y="44" width="19" height="15" rx="1.5" fill="#f6f6f6" /><path d="M17 48h19" /></g>
      <g className={styles.materialTwo}><rect x="38" y="44" width="19" height="15" rx="1.5" fill="#ededed" /><path d="M38 48h19" /></g>
      <g className={styles.materialThree}><rect x="27" y="27" width="19" height="15" rx="1.5" fill="#f6f6f6" /><path d="M27 31h19" /></g>
      <path d="M12 21h17m-4-4 4 4-4 4M68 34H52m4-4-4 4 4 4" stroke="#888" />
    </svg>
  );
  if (kind === "costs") return (
    <svg {...common}>
      <rect x="18" y="13" width="44" height="54" rx="3" fill="#fafafa" />
      <path d="M25 21h24M25 28h12" />
      <path className={styles.ledgerOne} d="M25 39h27" />
      <path className={styles.ledgerTwo} d="M25 48h27" />
      <path className={styles.ledgerThree} d="M25 57h27" />
      <text className={styles.rupee} x="48" y="31" fill="#222" stroke="none" fontSize="14" fontWeight="700">₹</text>
    </svg>
  );
  if (kind === "work") return (
    <svg {...common}>
      <path d="M11 65h58" />
      <g className={styles.brickOne}><rect x="16" y="49" width="23" height="12" rx="1" fill="#f5f5f5" /><rect x="41" y="49" width="23" height="12" rx="1" fill="#f5f5f5" /></g>
      <g className={styles.brickTwo}><rect x="23" y="35" width="23" height="12" rx="1" fill="#ededed" /><rect x="48" y="35" width="16" height="12" rx="1" fill="#ededed" /></g>
      <g className={styles.brickThree}><rect x="16" y="21" width="23" height="12" rx="1" fill="#f5f5f5" /><rect x="41" y="21" width="23" height="12" rx="1" fill="#f5f5f5" /></g>
      <path d="M12 17h55" stroke="#999" />
    </svg>
  );
  return (
    <svg {...common}>
      <circle cx="21" cy="31" r="12" fill="#f7f7f7" />
      <path d="M21 24v9m0 4h.01" strokeWidth="2.4" />
      <path d="M35 31h9" stroke="#999" />
      <circle className={styles.issueSignal} cx="39" cy="31" r="2" fill="#444" stroke="none" />
      <rect x="46" y="18" width="22" height="42" rx="2" fill="#fff" />
      <path d="M51 25h12" />
      <path className={styles.reportOne} d="M51 34h12" />
      <path className={styles.reportTwo} d="M51 41h12" />
      <path className={styles.reportThree} d="M51 48h9" />
      <path d="M12 65h56" />
    </svg>
  );
}

export function LandingTrackingCards() {
  const { ref, mode, paused, reduced, toggle } = useVisibleMotion();
  return (
    <div ref={ref} className={styles.cardsMotion} data-motion={mode}>
      <div className={styles.cardsControl}>
        <MotionToggle label="tracking illustrations" paused={paused} reduced={reduced} onClick={toggle} />
      </div>
      <div className="light-feature-grid">
        {trackingCards.map(({ kind, title, description }) => (
          <article key={kind}>
            <div className={styles.artTile} aria-hidden="true">
              <TrackingArtwork kind={kind} />
            </div>
            <h3>{title}</h3>
            <p>{description}</p>
          </article>
        ))}
        <div className="custom-tracking-note">
          <h3>Manage Tracking Metrics</h3>
          <p>Every site works differently. Add site-specific parameters and choose which numeric totals appear on your dashboard.</p>
        </div>
      </div>
    </div>
  );
}

export function HowConStatAnimation() {
  const { ref, mode, paused, reduced, toggle } = useVisibleMotion();
  const offsets = ["0s", "-12s", "-6s"];
  const innerDelays = ["-0.4s", "5.6s", "11.6s"];
  return (
    <div ref={ref} className={styles.workflow} data-motion={mode}>
      <div className={styles.workflowToolbar}>
        <span className={styles.sampleLabel}>Sample data</span>
        <MotionToggle label="workflow animation" paused={paused} reduced={reduced} onClick={toggle} />
      </div>
      <div
        className={styles.workflowStage}
        role="img"
        aria-label="Sample data showing a Daily Work entry for concrete, steel, or earthwork flowing into Site overview."
      >
        {workflowSamples.map((sample, index) => (
          <div
            key={sample.material}
            className={styles.workflowScene}
            style={{ "--scene-offset": offsets[index], "--inner-delay": innerDelays[index] } as CSSProperties}
            data-sample={sample.material.toLowerCase()}
            aria-hidden="true"
          >
            <div className={styles.workflowCard}>
              <div className={styles.entryHeading}>DAILY WORK</div>
              <div className={styles.entryMaterial}>
                <span className={styles.entrySymbol}><SampleSymbol kind={sample.material} /></span>
                <span><strong>{sample.material}</strong><small>{sample.block}</small></span>
              </div>
              <strong className={styles.entryActivity}>{sample.activity}</strong>
              <span className={styles.quantityLabel}>Quantity recorded</span>
              <strong className={styles.entryQuantity}>{sample.amount}</strong>
              <span className={styles.recordedBadge}><span aria-hidden="true">✓</span> Entry recorded</span>
            </div>
            <div className={styles.workflowTransfer}>
              <span className={styles.flowLine}><span className={styles.flowPulseOne} /></span>
              <span className={styles.workflowMark} aria-hidden="true"><span className="logo-mark">C<span /></span><small>ConStat</small></span>
              <span className={styles.flowLine}><span className={styles.flowPulseTwo} /></span>
            </div>
            <div className={styles.workflowCard}>
              <div className={styles.overviewHeading}><strong>Site overview</strong><span className={styles.updatedBadge}><span aria-hidden="true">✓</span> Updated</span></div>
              <span className={styles.overviewProject}>Sample project</span>
              <div className={styles.overviewStats}>
                <span><small>Workforce</small><strong>42</strong></span>
                <span><small>Equipment</small><strong>6</strong></span>
                <span><small>Open issues</small><strong>2</strong></span>
              </div>
              <span className={styles.latestLabel}>LATEST WORK ACTIVITY</span>
              <span className={styles.waitingLabel}>Waiting for the entry…</span>
              <div className={styles.latestActivity}>
                <span className={styles.latestSymbol}><SampleSymbol kind={sample.material} /></span>
                <span className={styles.latestDescription}><strong>{sample.activity}</strong><small>{sample.block} · {sample.material}</small></span>
                <strong className={styles.overviewValue}>{sample.amount}</strong>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
