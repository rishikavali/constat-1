"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, ReactNode } from "react";

type LandingTab = {
  id: string;
  label: string;
  icon?: ReactNode;
  content: ReactNode;
};

type TabClasses = {
  root?: string;
  tabs: string;
  tab: string;
  panels: string;
  panel: string;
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

export function LandingTabs({ label, items, classes, verticalOnDesktop = false }: {
  label: string;
  items: readonly LandingTab[];
  classes: TabClasses;
  verticalOnDesktop?: boolean;
}) {
  const prefix = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(0);
  const mobile = useSyncExternalStore(subscribeToLayout, () => window.matchMedia(mobileQuery).matches, () => false);
  const horizontal = !verticalOnDesktop || mobile;

  useEffect(() => {
    const tab = tabs.current[active];
    if (horizontal && tab) keepTabVisible(tab);
  }, [active, horizontal]);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = items.length - 1;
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
    <div className={classes.root}>
      <div className={classes.tabs} role="tablist" aria-label={label}
        aria-orientation={horizontal ? "horizontal" : "vertical"}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(active);
        }}>
        {items.map(({ id, label, icon }, index) => (
          <button key={id} type="button" role="tab" className={classes.tab}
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
            {icon && <ChevronRight size={17} aria-hidden="true" />}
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
