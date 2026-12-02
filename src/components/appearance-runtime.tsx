"use client";

import { useEffect, useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  applyAppearance,
  readAppearance,
} from "@/lib/appearance";

export function AppearanceRuntime() {
  const pathname = usePathname();
  useEffect(() => {
    const root = document.documentElement;
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Tab") root.dataset.fieldFocus = "keyboard";
    };
    const pointer = () => { root.dataset.fieldFocus = "pointer"; };
    window.addEventListener("keydown", keyboard, true);
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("touchstart", pointer, true);
    return () => {
      window.removeEventListener("keydown", keyboard, true);
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("touchstart", pointer, true);
    };
  }, []);
  useLayoutEffect(() => {
    const sync = () => applyAppearance(readAppearance(), pathname);
    const onStorage = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY || event.key === null) sync();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(APPEARANCE_CHANGE_EVENT, sync);
    sync();
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(APPEARANCE_CHANGE_EVENT, sync);
    };
  }, [pathname]);

  return null;
}
