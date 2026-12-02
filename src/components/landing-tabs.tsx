"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import styles from "./landing-tabs.module.css";

type LandingTab = {
  id: string;
  label: string;
  icon?: ReactNode;
  content: ReactNode;
};

type TabClasses = {
  root?: string;
  tabs: string;
  panels: string;
  panel: string;
};

function keepTabVisible(tab: HTMLButtonElement) {
  const strip = tab.parentElement;
  if (!strip || strip.scrollWidth <= strip.clientWidth) return;
  const bounds = strip.getBoundingClientRect();
  const target = tab.getBoundingClientRect();
  if (target.left < bounds.left) strip.scrollLeft += target.left - bounds.left;
  if (target.right > bounds.right) strip.scrollLeft += target.right - bounds.right;
}

export function LandingTabs({ label, items, classes }: {
  label: string;
  items: readonly LandingTab[];
  classes: TabClasses;
}) {
  const prefix = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(0);

  useEffect(() => {
    const tab = tabs.current[active];
    if (!tab?.parentElement) return;
    keepTabVisible(tab);
    const observer = new ResizeObserver(() => keepTabVisible(tab));
    observer.observe(tab.parentElement);
    return () => observer.disconnect();
  }, [active]);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = items.length - 1;
    let next: number;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = last; break;
      case "ArrowLeft": next = index === 0 ? last : index - 1; break;
      case "ArrowRight": next = index === last ? 0 : index + 1; break;
      default: return;
    }
    event.preventDefault();
    tabs.current[next]?.focus({ preventScroll: true });
  }

  return (
    <div className={classes.root}>
      <div className={classes.tabs} role="tablist" aria-label={label}
        aria-orientation="horizontal"
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(active);
        }}>
        {items.map(({ id, label, icon }, index) => (
          <button key={id} type="button" role="tab" className={styles.tab}
            ref={element => { tabs.current[index] = element; }}
            id={`${prefix}-tab-${id}`}
            aria-controls={`${prefix}-panel-${id}`}
            aria-selected={active === index} tabIndex={focused === index ? 0 : -1}
            onClick={() => {
              setActive(index);
              setFocused(index);
            }}
            onFocus={event => {
              setFocused(index);
              keepTabVisible(event.currentTarget);
            }}
            onKeyDown={event => moveFocus(event, index)}>
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className={classes.panels}>
        {items.map(({ id, content }, index) => (
          <div key={id} role="tabpanel" className={classes.panel}
            id={`${prefix}-panel-${id}`} aria-labelledby={`${prefix}-tab-${id}`}
            aria-hidden={active !== index || undefined} inert={active !== index} tabIndex={active === index ? 0 : -1}>
            {content}
          </div>
        ))}
      </div>
    </div>
  );
}
