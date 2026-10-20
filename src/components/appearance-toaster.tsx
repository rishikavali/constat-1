"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Toaster } from "sonner";
import {
  APPEARANCE_CHANGE_EVENT,
  APPEARANCE_STORAGE_KEY,
  appearanceForPath,
  readAppearance,
  type Appearance,
} from "@/lib/appearance";

export function AppearanceToaster() {
  const pathname = usePathname();
  const [appearance, setAppearance] = useState<Appearance>("light");

  useEffect(() => {
    const sync = () => setAppearance(readAppearance());
    const onStorage = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY || event.key === null) sync();
    };
    sync();
    window.addEventListener("storage", onStorage);
    window.addEventListener(APPEARANCE_CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(APPEARANCE_CHANGE_EVENT, sync);
    };
  }, []);

  return <Toaster theme={appearanceForPath(pathname, appearance)} position="bottom-right" closeButton />;
}
