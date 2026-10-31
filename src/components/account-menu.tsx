"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Building2, ChevronDown, LogOut, UserRound } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { toast } from "sonner";
import { useStore } from "./store";

export function AccountMenu() {
  const { user, role, logout } = useStore();
  const [openedAtPath, setOpenedAtPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemsRef = useRef<(HTMLAnchorElement | HTMLButtonElement | null)[]>([]);
  const router = useRouter();
  const pathname = usePathname();
  const open = openedAtPath === pathname;
  const setOpen = useCallback((value: boolean | ((previous: boolean) => boolean)) => {
    setOpenedAtPath((previousPath) => {
      const next = typeof value === "function" ? value(previousPath === pathname) : value;
      return next ? pathname : null;
    });
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    itemsRef.current[0]?.focus();
    const dismissOutside = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [open, setOpen]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = itemsRef.current.filter((item): item is HTMLAnchorElement | HTMLButtonElement => Boolean(item));
    const current = items.indexOf(document.activeElement as HTMLAnchorElement | HTMLButtonElement);
    let next = current;
    if (event.key === "ArrowDown") next = (current + 1) % items.length;
    else if (event.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else return;
    event.preventDefault();
    items[next]?.focus();
  };

  return (
    <div className="account-menu-anchor" ref={anchorRef} onBlur={(event) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      // A pointer press can blur the focused menu item with a null relatedTarget.
      // Let its click activate before deciding whether focus left the menu.
      window.setTimeout(() => {
        if (!anchorRef.current?.contains(document.activeElement)) setOpen(false);
      }, 0);
    }}>
      <button
        ref={triggerRef}
        className="account-trigger"
        aria-label="Open account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? "workspace-account-menu" : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); }
        }}
      >
        <UserRound size={18} />
        <span>{user?.fullName}</span>
        <ChevronDown className="account-trigger-chevron" size={14} aria-hidden="true" />
      </button>
      {open && <div id="workspace-account-menu" className="account-dropdown" role="menu" aria-label="Account menu" onKeyDown={onMenuKeyDown}>
        <div className="account-menu-identity">
          <strong>{user?.fullName ?? "Your account"}</strong>
          <span>{role}</span>
          <span>{user?.email}</span>
        </div>
        <div className="account-menu-options">
          <Link role="menuitem" ref={(node) => { itemsRef.current[0] = node; }} href="/profile" onClick={() => setOpen(false)}><UserRound size={17} aria-hidden="true" />Profile</Link>
          <Link role="menuitem" ref={(node) => { itemsRef.current[1] = node; }} href="/my-sites" onClick={() => setOpen(false)}><Building2 size={17} aria-hidden="true" />My Sites</Link>
          <div className="account-menu-divider" role="separator" />
          <button role="menuitem" ref={(node) => { itemsRef.current[2] = node; }} type="button" disabled={busy} onClick={async () => {
            if (busy) return;
            setBusy(true);
            try {
              await logout();
              setOpen(false);
              router.replace("/login");
            } catch {
              toast.error("Could not clear the session. Please try again.");
            } finally { setBusy(false); }
          }}><LogOut size={17} aria-hidden="true" />Logout</button>
        </div>
      </div>}
    </div>
  );
}
