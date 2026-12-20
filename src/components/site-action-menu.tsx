"use client";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";

/** Children stay mounted when closed so their existing dialogs keep ownership
 * of their state. The menu portal avoids clipping inside the sites table. */
export function SiteActionMenu({ name, children }: { name: string; children: ReactNode }) {
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const [mounted, setMounted] = useState(false);
  const close = (focus = false) => { setPosition(null); if (focus) trigger.current?.focus(); };
  const show = () => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const margin = 8;
    const gap = 6;
    const above = rect.top - margin - gap;
    const below = window.innerHeight - rect.bottom - margin - gap;
    const openAbove = below < 220 && above > below;
    setMounted(true);
    setPosition({
      ...(openAbove ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
      maxHeight: Math.max(0, openAbove ? above : below),
      right: Math.max(margin, Math.min(window.innerWidth - rect.right, window.innerWidth - 220 - margin)),
    });
  };
  useEffect(() => {
    if (!position) return;
    panel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const outside = (event: PointerEvent) => { if (!panel.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setPosition(null); };
    const dismiss = () => setPosition(null);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", dismiss);
    return () => { document.removeEventListener("pointerdown", outside); window.removeEventListener("resize", dismiss); };
  }, [position]);
  return <>
    <button ref={trigger} type="button" className="btn btn-ghost" aria-label={`Manage site: ${name}`} aria-haspopup="menu" aria-controls={id} aria-expanded={!!position}
      onClick={() => position ? close() : show()} onKeyDown={event => { if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); show(); } }}>
      Manage site <ChevronDown size={14} aria-hidden="true" />
    </button>
    {mounted && createPortal(<div id={id} ref={panel} role="menu" aria-label={`Manage ${name}`} className="site-action-menu" hidden={!position}
      style={position ?? undefined} onClick={event => { if ((event.target as HTMLElement).closest('button[role="menuitem"]')) close(true); }}
      onKeyDown={event => {
        if (!position || !panel.current?.contains(event.target as Node)) return;
        const items = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ?? []);
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
        if (event.key === "Tab") close(true);
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          items[event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
        }
      }}>{children}</div>, document.body)}
  </>;
}
