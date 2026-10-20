"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useId, type MouseEvent, type ReactNode } from "react";

export function SidebarGroup({
  label,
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
      {!href && <span>{label}</span>}
      <ChevronRight size={15} aria-hidden="true" />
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
            title={description || undefined}
            aria-describedby={
              description ? `${panelId}-description` : undefined
            }
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
          >
            <span>{label}</span>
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
        className={`nav-group-content ${expanded ? "is-expanded" : ""}`}
        aria-hidden={!expanded}
        inert={!expanded}
      >
        <div className="nav-group-links">{children}</div>
      </div>
    </div>
  );
}
