"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  SiteDateCache,
  idleSiteDate,
  siteDateKey,
  siteDateAvailability,
} from "@/lib/site-date-cache";
import { kolkataDay } from "@/lib/dashboard-date-range";

export function useKolkataToday() {
  const [day, setDay] = useState(kolkataDay);
  useEffect(() => {
    const refresh = () => setDay(kolkataDay());
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return day;
}

const cache = new SiteDateCache();
export function useSiteDateBoundary(
  projectId: string,
  mode: string,
  actorId: string,
  companyId: string,
) {
  const key = siteDateKey(actorId, companyId, projectId);
  const subscribe = useCallback(
    (listener: () => void) => cache.subscribe(key, listener),
    [key],
  );
  const snapshot = useCallback(() => cache.snapshot(key), [key]);
  const result = useSyncExternalStore(subscribe, snapshot, () => idleSiteDate);
  const read = useCallback(async () => {
    const response = await fetch(
      `/api/sites/${encodeURIComponent(projectId)}/date-boundary`,
      { cache: "no-store" },
    );
    const data = await response.json();
    if (
      !response.ok ||
      data.projectId !== projectId ||
      typeof data.minimumDate !== "string"
    )
      throw new Error(
        data.error || "The site's verified paid start date is unavailable.",
      );
    return data.minimumDate as string;
  }, [projectId]);
  useEffect(() => {
    if (mode === "supabase" && key) void cache.load(key, read);
  }, [mode, key, read]);
  return {
    ...siteDateAvailability(mode, key, result),
    retry: () => {
      if (mode === "supabase" && key) void cache.load(key, read, true);
    },
  };
}
