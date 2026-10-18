"use client";

import { useLayoutEffect } from "react";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  applyAppearance,
  readAppearance,
} from "@/lib/appearance";

export function AppearanceRuntime() {
  useLayoutEffect(() => {
    const sync = () => applyAppearance(readAppearance());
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
  }, []);

  return null;
}
