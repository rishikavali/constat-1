"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";

export function SidebarGroup({
  label,
  initiallyOpen,
  children,
  className = "",
  hidden = false,
  description,
  searchQuery = "",
  href,
  active = false,
  pending = false,
  onNavigate,
}: {
  label: string;
  initiallyOpen: boolean;
  children: ReactNode;
  className?: string;
  hidden?: boolean;
  description?: string;
  searchQuery?: string;
  href?: string;
  active?: boolean;
  pending?: boolean;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [previousInitiallyOpen, setPreviousInitiallyOpen] = useState(initiallyOpen);
  if (initiallyOpen !== previousInitiallyOpen) {
    setPreviousInitiallyOpen(initiallyOpen);
    if (initiallyOpen) setOpen(true);
  }
  // Search expansion is temporary; toggling results never changes normal preferences.
  const [searchState, setSearchState] = useState({
    query: searchQuery,
    open: true,
  });
  if (searchState.query !== searchQuery) {
    setSearchState({ query: searchQuery, open: true });
  }
  const expanded = searchQuery
    ? searchState.query !== searchQuery || searchState.open
    : open;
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
      onClick={() =>
        searchQuery
          ? setSearchState({ query: searchQuery, open: !expanded })
          : setOpen((previous) => !previous)
      }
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
            className="nav-group-page-link"
            title={description || undefined}
            aria-describedby={
              description ? `${panelId}-description` : undefined
            }
            aria-current={active ? "page" : undefined}
            data-nav-pending={pending ? "true" : undefined}
            onNavigate={onNavigate}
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
