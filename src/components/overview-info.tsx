"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Info } from "lucide-react";

export function OverviewInfo({ label, children }: { label: string; children: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return (
    <div className="overview-info" ref={root}>
      <button
        type="button"
        className="overview-info-trigger"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen(true)}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") setOpen(true); }}
        onPointerLeave={(event) => { if (event.pointerType === "mouse" && !root.current?.contains(document.activeElement)) setOpen(false); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setOpen(false);
            event.currentTarget.blur();
          }
        }}
      >
        <Info size={15} aria-hidden="true" />
      </button>
      <p className="overview-info-popup" id={id} role="tooltip" hidden={!open}>{children}</p>
    </div>
  );
}
