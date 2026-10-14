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
}: {
  label: string;
  initiallyOpen: boolean;
  children: ReactNode;
  className?: string;
  hidden?: boolean;
  description?: string;
}) {
  const [open, setOpen] = useState(initiallyOpen);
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
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((expanded) => !expanded)}
      >
        <span>{label}</span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>
      {description && <span id={`${panelId}-description`} className="nav-group-description">{description}</span>}
      <div
        id={panelId}
        className={`nav-group-content ${open ? "is-expanded" : ""}`}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="nav-group-links">{children}</div>
      </div>
    </div>
  );
}
