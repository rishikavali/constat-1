"use client";

import { ChevronRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

export function SidebarGroup({
  label,
  initiallyOpen,
  children,
  className = "",
  hidden = false,
  description,
  searchQuery = "",
}: {
  label: string;
  initiallyOpen: boolean;
  children: ReactNode;
  className?: string;
  hidden?: boolean;
  description?: string;
  searchQuery?: string;
}) {
  const [open, setOpen] = useState(initiallyOpen);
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

  return (
    <div
      className={`nav-group nav-group-collapsible ${className}`}
      hidden={hidden}
    >
      <button
        type="button"
        className="nav-group-toggle"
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
        <span>{label}</span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>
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
