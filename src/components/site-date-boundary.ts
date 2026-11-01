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
export function acceptSiteDateBoundary(
  actorId: string,
  companyId: string,
  projectId: string,
  date: unknown,
) {
  return cache.accept(siteDateKey(actorId, companyId, projectId), date);
}

export function loadSiteDateBoundary(
  actorId: string,
  companyId: string,
  projectId: string,
  force = false,
) {
  const key = siteDateKey(actorId, companyId, projectId);
  if (!key) return Promise.resolve();
  return cache.load(key, async () => {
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
  }, force);
}

export function useSiteDateBoundary(
  projectId: string,
  mode: string,
  actorId: string,
  companyId: string,
  active = true,
) {
  const key = siteDateKey(actorId, companyId, projectId);
  const subscribe = useCallback(
    (listener: () => void) => cache.subscribe(key, listener),
    [key],
  );
  const snapshot = useCallback(() => cache.snapshot(key), [key]);
  const result = useSyncExternalStore(subscribe, snapshot, () => idleSiteDate);
  const availability = siteDateAvailability(mode, key, result);
  const [slowRequest, setSlowRequest] = useState<{
    key: string;
    state: typeof result;
  } | null>(null);
  useEffect(() => {
    if (!availability.loading) return;
    // Brief background reads should not flash a loading message. A new site or
    // retry has a different snapshot, so it never inherits a previous indicator.
    const timeout = window.setTimeout(
      () => setSlowRequest({ key, state: result }),
      700,
    );
    return () => window.clearTimeout(timeout);
  }, [availability.loading, key, result]);
  return {
    ...availability,
    showLoading:
      availability.loading &&
      slowRequest?.key === key &&
      slowRequest.state === result,
    retry: () => {
      if (active && mode === "supabase" && key)
        void loadSiteDateBoundary(actorId, companyId, projectId, true);
    },
  };
}
