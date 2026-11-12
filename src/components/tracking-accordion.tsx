"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ChevronRight } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { interactionEase, useReducedMotion } from "./interaction-motion";

gsap.registerPlugin(useGSAP);

export function TrackingAccordion({
  id,
  title,
  count,
  icon,
  expanded,
  onToggle,
  actions,
  children,
  className = "",
}: {
  id?: string;
  title: string;
  count?: string;
  icon?: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const chevronRef = useRef<SVGSVGElement>(null);
  const initialized = useRef(false);
  const reduced = useReducedMotion();

  useGSAP(() => {
    const panel = panelRef.current;
    const chevron = chevronRef.current;
    if (!panel || !chevron) return;
    if (!initialized.current || reduced) {
      gsap.killTweensOf([panel, chevron]);
      gsap.set(panel, { height: expanded ? "auto" : 0, opacity: expanded ? 1 : 0 });
      gsap.set(chevron, { rotation: expanded ? 90 : 0 });
      initialized.current = true;
      return;
    }
    gsap.to(panel, {
      height: expanded ? panel.scrollHeight : 0,
      opacity: expanded ? 1 : 0,
      duration: 0.2,
      ease: interactionEase,
      overwrite: "auto",
      onComplete: () => { if (expanded) gsap.set(panel, { height: "auto" }); },
    });
    gsap.to(chevron, { rotation: expanded ? 90 : 0, duration: 0.18, ease: interactionEase, overwrite: "auto" });
  }, { dependencies: [expanded, reduced], scope: panelRef });

  return (
    <section id={id} className={`tracking-accordion ${className}`}>
      <div className="tracking-accordion-heading">
        <h3>
          <button type="button" className="tracking-accordion-toggle" aria-expanded={expanded} aria-controls={panelId} onClick={onToggle}>
            <ChevronRight ref={chevronRef} size={17} aria-hidden="true" />
            {icon && <span className="tracking-accordion-icon" aria-hidden="true">{icon}</span>}
            <span className="tracking-accordion-name">{title}</span>
            {count && <span className="tracking-accordion-count">{count}</span>}
          </button>
        </h3>
        {actions && <div className="tracking-accordion-actions">{actions}</div>}
      </div>
      <div id={panelId} ref={panelRef} className="tracking-accordion-panel" aria-hidden={!expanded} inert={!expanded}>
        <div className="tracking-accordion-content">{children}</div>
      </div>
    </section>
  );
}
