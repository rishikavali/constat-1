"use client";

import { ChevronRight, type LucideIcon } from "lucide-react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import Link from "next/link";
import { useId, useRef, type MouseEvent, type ReactNode } from "react";
import { interactionEase, useReducedMotion } from "./interaction-motion";

gsap.registerPlugin(useGSAP);

export function SidebarGroup({
  label,
  icon: Icon,
  collapsed = false,
  expanded,
  onToggle,
  children,
  className = "",
  hidden = false,
  description,
  href,
  active = false,
  onNavigate,
}: {
  label: string;
  icon?: LucideIcon;
  collapsed?: boolean;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
  className?: string;
  hidden?: boolean;
  description?: string;
  href?: string;
  active?: boolean;
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const chevronRef = useRef<SVGSVGElement>(null);
  const initialized = useRef(false);
  const reduced = useReducedMotion();

  useGSAP(() => {
    if (!label || !panelRef.current || !chevronRef.current) return;
    const panel = panelRef.current;
    const chevron = chevronRef.current;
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
    gsap.to(chevron, {
      rotation: expanded ? 90 : 0,
      duration: 0.18,
      ease: interactionEase,
      overwrite: "auto",
    });
  }, { dependencies: [expanded, reduced], scope: panelRef });

  if (!label)
    return (
      <div className={`nav-group ${className}`} hidden={hidden}>
        {children}
      </div>
    );

  const toggle = (
    <button
      type="button"
      className={`nav-group-toggle${href ? " nav-group-chevron" : ""}`}
      aria-label={
        href ? `${expanded ? "Collapse" : "Expand"} ${label}` : undefined
      }
      title={description || undefined}
      aria-describedby={description ? `${panelId}-description` : undefined}
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={onToggle}
    >
      {!href && <span className="nav-group-toggle-label">{Icon && <Icon size={17} aria-hidden="true" />}<span className="sidebar-motion-label">{label}</span></span>}
      <ChevronRight ref={chevronRef} size={15} aria-hidden="true" />
    </button>
  );

  return (
    <div
      className={`nav-group nav-group-collapsible ${className}`}
      hidden={hidden}
    >
      {href ? (
        <div className="nav-group-heading">
          <Link
            href={href}
            prefetch={false}
            className="nav-group-page-link"
            title={collapsed ? label : description || undefined}
            aria-describedby={
              description ? `${panelId}-description` : undefined
            }
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
          >
            {Icon && <Icon size={17} aria-hidden="true" />}
            <span className="sidebar-motion-label">{label}</span>
          </Link>
          {toggle}
        </div>
      ) : (
        toggle
      )}
      {description && (
        <span id={`${panelId}-description`} className="nav-group-description">
          {description}
        </span>
      )}
      <div
        id={panelId}
        ref={panelRef}
        className={`nav-group-content ${expanded ? "is-expanded" : ""}`}
        aria-hidden={!expanded}
        inert={!expanded}
      >
        <div className="nav-group-links">{children}</div>
      </div>
    </div>
  );
}
