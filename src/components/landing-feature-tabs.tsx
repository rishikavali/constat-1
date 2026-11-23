"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import styles from "./landing-feature-explorer.module.css";

type Preview = {
  id: string;
  label: string;
  description: string;
  icon: ReactNode;
  content: ReactNode;
};

const mobileQuery = "(max-width: 740px)";

function subscribeToLayout(notify: () => void) {
  const query = window.matchMedia(mobileQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

function keepTabVisible(tab: HTMLButtonElement) {
  const strip = tab.parentElement;
  if (!strip || strip.scrollWidth <= strip.clientWidth) return;
  const bounds = strip.getBoundingClientRect();
  const target = tab.getBoundingClientRect();
  if (target.left < bounds.left) strip.scrollLeft += target.left - bounds.left;
  if (target.right > bounds.right) strip.scrollLeft += target.right - bounds.right;
}

export function LandingFeatureTabs({ previews }: { previews: readonly Preview[] }) {
  const prefix = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(0);
  const horizontal = useSyncExternalStore(subscribeToLayout, () => window.matchMedia(mobileQuery).matches, () => false);

  useEffect(() => {
    const tab = tabs.current[active];
    if (horizontal && tab) keepTabVisible(tab);
  }, [active, horizontal]);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = previews.length - 1;
    let next: number;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = last; break;
      case horizontal ? "ArrowLeft" : "ArrowUp": next = index === 0 ? last : index - 1; break;
      case horizontal ? "ArrowRight" : "ArrowDown": next = index === last ? 0 : index + 1; break;
      default: return;
    }
    event.preventDefault();
    tabs.current[next]?.focus({ preventScroll: true });
  }

  return (
    <div className={styles.explorer}>
      <div className={styles.tabs} role="tablist" aria-label="Tracking areas"
        aria-orientation={horizontal ? "horizontal" : "vertical"}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(active);
        }}>
        {previews.map(({ id, label, icon }, index) => (
          <button key={id} type="button" role="tab" className={styles.tab}
            ref={element => { tabs.current[index] = element; }}
            id={`${prefix}-tab-${id}`}
            aria-controls={`${prefix}-panel-${id}`}
            aria-selected={active === index} tabIndex={focused === index ? 0 : -1}
            onClick={() => setActive(index)}
            onFocus={event => {
              setFocused(index);
              keepTabVisible(event.currentTarget);
            }}
            onKeyDown={event => moveFocus(event, index)}>
            {icon}
            <span>{label}</span>
            <ChevronRight size={17} aria-hidden="true" />
          </button>
        ))}
      </div>
      {/* The inactive previews contribute their natural height while remaining out of the focus and accessibility trees. */}
      <div className={styles.previewStack}>
        {previews.map(({ id, label, description, content }, index) => (
          <div key={id} role="tabpanel" className={`${styles.preview} group-summary-page`}
            id={`${prefix}-panel-${id}`} aria-labelledby={`${prefix}-tab-${id}`}
            aria-hidden={active !== index || undefined} inert={active !== index} tabIndex={active === index ? 0 : -1}>
            <header className={styles.previewHeading}>
              <div>
                <h3>{label}</h3>
                <p>{description}</p>
              </div>
              <span className={styles.sampleLabel}>Sample data</span>
            </header>
            {content}
          </div>
        ))}
      </div>
    </div>
  );
}
