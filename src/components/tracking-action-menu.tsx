"use client";

import { MoreHorizontal } from "lucide-react";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useId, useRef, useState } from "react";

export function TrackingActionMenu({ name, disabled, onEdit, onEditFields, onRemove, actionLabel = "Remove", destructive = false }: { name: string; disabled?: boolean; onEdit?: () => void; onEditFields?: () => void; onRemove: () => void; actionLabel?: string; destructive?: boolean }) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) setPosition({ top: Math.min(rect.bottom + 5, window.innerHeight - 56), left: Math.max(8, Math.min(rect.right - 176, window.innerWidth - 184)) });
  }, []);
  const show = () => { place(); setOpen(true); requestAnimationFrame(() => menuRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus()); };

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnFocus = (event: FocusEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOnFocus);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOnFocus);
    };
  }, [open, place]);

  return <>
    <button ref={triggerRef} type="button" className="tracking-action-trigger" aria-label={`Actions for ${name}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled} onClick={() => open ? setOpen(false) : show()} onKeyDown={(event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault(); show();
      }
    }}><MoreHorizontal size={17} aria-hidden="true" /></button>
    {open && typeof document !== "undefined" && createPortal(
      <div id={id} ref={menuRef} role="menu" aria-label={`Actions for ${name}`} className="tracking-action-menu" style={position} onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
          const current = items.indexOf(document.activeElement as HTMLElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowDown" ? (current + 1) % items.length : (current - 1 + items.length) % items.length;
          items[next]?.focus();
        }
      }}>{onEdit && <button type="button" role="menuitem" onClick={() => { setOpen(false); triggerRef.current?.focus(); onEdit(); }}>Edit group</button>}{onEditFields && <button type="button" role="menuitem" onClick={() => { setOpen(false); onEditFields(); }}>Edit fields</button>}<button type="button" role="menuitem" className={`tracking-action-remove${destructive ? " tracking-action-destructive" : ""}`} onClick={() => { setOpen(false); triggerRef.current?.focus(); onRemove(); }}>{actionLabel}</button></div>,
      document.body,
    )}
  </>;
}
