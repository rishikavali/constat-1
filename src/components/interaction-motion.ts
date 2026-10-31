"use client";

import { useRef, useSyncExternalStore } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

function subscribe(callback: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function snapshot() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

export const interactionEase = "power2.out";
export const interactionDuration = 0.22;

export function useTabMotion(selected: string) {
  const listRef = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  const reduced = useReducedMotion();
  useGSAP(() => {
    const list = listRef.current;
    const selectedTab = list?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    const indicator = list?.querySelector<HTMLElement>(".tab-motion-indicator");
    const body = list?.nextElementSibling as HTMLElement | null;
    if (!list || !selectedTab || !indicator || !body?.classList.contains("tab-motion-body")) return;
    const segmented = list.classList.contains("access-tabs") || !!list.closest(".tracking-shell");
    const bounds = () => ({
      x: selectedTab.offsetLeft,
      y: segmented ? selectedTab.offsetTop : list.clientHeight - 2,
      width: selectedTab.offsetWidth,
      height: segmented ? selectedTab.offsetHeight : 2,
    });
    if (!initialized.current || reduced) {
      gsap.killTweensOf([body, indicator]);
      gsap.set(body, { opacity: 1, y: 0 });
      gsap.set(indicator, bounds());
      list.classList.add("tab-motion-ready");
      initialized.current = true;
    } else {
      gsap.to(indicator, { ...bounds(), duration: 0.18, ease: interactionEase, overwrite: "auto" });
      gsap.fromTo(body, { opacity: 0.6, y: 3 }, {
        opacity: 1,
        y: 0,
        duration: 0.16,
        ease: "power1.out",
        overwrite: "auto",
      });
    }
    if (typeof ResizeObserver === "undefined") return;
    let lastBounds = bounds();
    const observer = new ResizeObserver(() => {
      const nextBounds = bounds();
      if (Object.keys(nextBounds).every((key) =>
        nextBounds[key as keyof typeof nextBounds] === lastBounds[key as keyof typeof lastBounds])) return;
      lastBounds = nextBounds;
      gsap.killTweensOf(indicator);
      gsap.set(indicator, nextBounds);
    });
    observer.observe(list);
    observer.observe(selectedTab);
    return () => observer.disconnect();
  }, { dependencies: [selected, reduced], scope: listRef });
  return listRef;
}
