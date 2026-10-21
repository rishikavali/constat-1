"use client";

import { useEffect, useRef, useState } from "react";
import { CircleAlert, Fuel, Hammer, Package, Users } from "lucide-react";

const WORKFLOW_DURATION = 3800;

export function workflowStage(elapsed: number) {
  if (elapsed >= WORKFLOW_DURATION) return "review";
  if (elapsed >= 2500) return "updated";
  if (elapsed >= 1100) return "recording";
  return "ready";
}

export function LandingProductPreview() {
  const sectionRef = useRef<HTMLElement>(null);
  const elapsedRef = useRef(0);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [inView, setInView] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => {
      setReducedMotion(preference.matches);
      if (preference.matches) setPlaying(false);
    };
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const observer = new IntersectionObserver(([entry]) => {
      setInView(entry.isIntersecting);
      if (!entry.isIntersecting) setPlaying(false);
    });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const pauseWhenHidden = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => document.removeEventListener("visibilitychange", pauseWhenHidden);
  }, []);

  useEffect(() => {
    if (!playing || !inView || reducedMotion) return;
    let previous = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = Math.min(now - previous, 150);
      previous = now;
      const next = Math.min(WORKFLOW_DURATION, elapsedRef.current + delta);
      elapsedRef.current = next;
      setElapsed(next);
      if (next >= WORKFLOW_DURATION) setPlaying(false);
    }, 80);
    return () => window.clearInterval(timer);
  }, [playing, inView, reducedMotion]);

  const stage = workflowStage(elapsed);
  const updated = stage === "updated" || stage === "review";
  const started = elapsed > 0;
  const buttonLabel = playing
    ? "Pause workflow"
    : !started
      ? "Watch the workflow"
      : stage === "review"
        ? "Replay workflow"
        : "Resume workflow";

  function startOrPause() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (!started || stage === "review") {
      const next = reducedMotion ? WORKFLOW_DURATION : 0;
      elapsedRef.current = next;
      setElapsed(next);
    }
    if (!reducedMotion) setPlaying(true);
  }

  const stats = [
    [Fuel, "Diesel filled", "184 L", "Sample day"],
    [Users, "Total workforce", "42", "11 technical · 31 labour"],
    [Hammer, "Work activities", updated ? "9" : "8", updated ? "6 completed · 3 ongoing" : "5 completed · 3 ongoing"],
    [CircleAlert, "Open site issues", "2", "1 high priority"],
  ] as const;

  return (
    <section
      ref={sectionRef}
      className="landing-section sample-dashboard-section"
      aria-labelledby="sample-dashboard-title"
    >
      <div className="sample-dashboard-intro">
        <div>
          <span className="eyebrow">PRODUCT PREVIEW</span>
          <h2 id="sample-dashboard-title">See your site at a glance.</h2>
        </div>
        <p>Daily records become a clearer picture of your site.</p>
      </div>

      <div className="sample-dashboard-frame" aria-label="Sample ConStat dashboard">
        <header className="sample-dashboard-bar">
          <div>
            <span>SITE OVERVIEW</span>
            <strong>Sample project</strong>
          </div>
          <span className="sample-dashboard-status">SAMPLE DATA</span>
        </header>

        <div className="sample-dashboard-stats">
          {stats.map(([Icon, label, value, detail]) => (
            <article key={label} className={label === "Work activities" && updated ? "sample-stat-updated" : undefined}>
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
              <div><dt>Cement</dt><dd>146 bags</dd></div>
              <div><dt>Steel</dt><dd>18.4 tonnes</dd></div>
              <div><dt>Sand</dt><dd>62 m³</dd></div>
            </dl>
          </section>
          <section aria-label="Sample site activity">
            <header>
              <h3>Site activity</h3>
              <span>Sample day</span>
            </header>
            <dl>
              <div><dt>Equipment used</dt><dd>6 items</dd></div>
              <div><dt>Technical attendance</dt><dd>11 of 12</dd></div>
              <div><dt>Site expenses</dt><dd>₹28,600</dd></div>
            </dl>
          </section>
        </div>
      </div>

      <div className="sample-workflow" aria-label="Sample recording workflow">
        <ol className="sample-workflow-steps">
          <li>Record work</li>
          <li>See the update</li>
          <li>Review progress</li>
        </ol>
        <div className="sample-workflow-demonstration" data-stage={stage}>
          <div className="sample-workflow-entry">
            <span>DAILY WORK · SAMPLE ENTRY</span>
            <strong>Foundation pour</strong>
            <small>
              {stage === "ready" ? "Ready to record" : stage === "recording" ? "Recording…" : "Recorded · Today"}
            </small>
            <span
              className="sample-workflow-progress"
              aria-hidden="true"
              style={{ transform: `scaleX(${Math.min(1, Math.max(0, (elapsed - 1100) / 1400))})` }}
            />
          </div>
          <span className="sample-workflow-arrow" aria-hidden="true">→</span>
          <div className="sample-workflow-result">
            <Package size={19} aria-hidden="true" />
            <span>Work activities</span>
            <strong>{updated ? "9" : "8"}</strong>
          </div>
        </div>
        <div className="sample-workflow-controls">
          <button type="button" className="btn sample-workflow-button" onClick={startOrPause}>
            {buttonLabel}
          </button>
          {started && stage !== "review" && (
            <button
              type="button"
              className="sample-workflow-replay"
              onClick={() => {
                const next = reducedMotion ? WORKFLOW_DURATION : 0;
                elapsedRef.current = next;
                setElapsed(next);
                setPlaying(!reducedMotion);
              }}
            >
              Replay
            </button>
          )}
          <span className="sample-workflow-message" role="status" aria-live="polite">
            {stage === "review"
              ? "Sample entry recorded. The dashboard now shows 9 work activities."
              : stage === "updated"
                ? "Sample dashboard updated: 9 work activities."
                : stage === "recording"
                  ? "Recording the sample daily work entry…"
                  : "A short demonstration using sample data."}
          </span>
        </div>
      </div>
    </section>
  );
}
