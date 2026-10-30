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
    const selectedTab = listRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!selectedTab) return;
    if (!initialized.current || reduced) {
      gsap.killTweensOf(selectedTab);
      gsap.set(selectedTab, { opacity: 1, y: 0 });
      initialized.current = true;
      return;
    }
    gsap.fromTo(selectedTab, { opacity: 0.72, y: 3 }, {
      opacity: 1,
      y: 0,
      duration: 0.18,
      ease: interactionEase,
      overwrite: "auto",
    });
  }, { dependencies: [selected, reduced], scope: listRef });
  return listRef;
}
