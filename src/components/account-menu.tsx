"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Building2, ChevronDown, LogOut, UserRound } from "lucide-react";
import { useCallback, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { toast } from "sonner";
import { useStore } from "./store";

export function AccountMenu() {
  const { user, role, logout } = useStore();
  const [openedAtPath, setOpenedAtPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [anchorNode, setAnchorNode] = useState<HTMLDivElement | null>(null);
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
    <div className="account-menu-anchor" ref={setAnchorNode}>
      <Dialog.Root open={open} onOpenChange={setOpen} modal={false}>
        <Dialog.Trigger asChild>
          <button
            className="account-trigger"
            aria-label="Open account menu"
            aria-expanded={open}
            aria-controls={open ? "workspace-account-menu" : undefined}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); }
            }}
          >
            <UserRound size={18} />
            <span>{user?.fullName}</span>
            <ChevronDown className="account-trigger-chevron" size={14} aria-hidden="true" />
          </button>
        </Dialog.Trigger>
        <Dialog.Portal container={anchorNode}>
          <Dialog.Content
            id="workspace-account-menu"
            className="account-dropdown"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => { event.preventDefault(); itemsRef.current[0]?.focus(); }}
            onKeyDown={onMenuKeyDown}
          >
            <div className="account-menu-identity">
              <Dialog.Title asChild><strong>{user?.fullName ?? "Your account"}</strong></Dialog.Title>
              <span>{role}</span>
              <span>{user?.email}</span>
            </div>
            <div className="account-menu-options">
              <Link ref={(node) => { itemsRef.current[0] = node; }} href="/profile" onClick={() => setOpen(false)}><UserRound size={17} aria-hidden="true" />Profile</Link>
              <Link ref={(node) => { itemsRef.current[1] = node; }} href="/my-sites" onClick={() => setOpen(false)}><Building2 size={17} aria-hidden="true" />My Sites</Link>
              <div className="account-menu-divider" aria-hidden="true" />
              <button ref={(node) => { itemsRef.current[2] = node; }} type="button" disabled={busy} onClick={async () => {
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
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
