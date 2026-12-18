"use client";

import { useEffect, useState } from "react";
import { useStore } from "./store";

export async function fetchDailySiteData<T>(projectId: string, date: string, view: "card" | "report", signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams({ siteId: projectId, date, view });
  const response = await fetch(`/api/workspace/on-site?${query}`, { cache: "no-store", signal });
  if (response.redirected) throw new Error("Sign in again to view site activity.");
  const data = await response.json().catch(() => null);
  if (!data) throw new Error("Site activity could not be loaded. Try again.");
  if (!response.ok) throw new Error(data.error ?? "Site activity could not be loaded.");
  return data;
}

export function useDailySiteData<T>(projectId: string, date: string, view: "card" | "report", enabled: boolean) {
  const { mode, workspace, trackingMetricIds, trackingViewMetricIds, canViewSummaries, canViewWorkValues } = useStore();
  const [attempt, setAttempt] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: T; error: string }>();
  const grants = trackingViewMetricIds ?? trackingMetricIds;
  const key = enabled && mode === "supabase" && (view === "card" || canViewSummaries)
    ? JSON.stringify([workspace.authUser?.id, projectId, date, grants, view, attempt, view === "report" && canViewWorkValues]) : "";
  if (result && result.key !== key) setResult(undefined);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    void fetchDailySiteData<T>(projectId, date, view, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ key, data, error: "" });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : "Site activity could not be loaded." });
    });
    return () => controller.abort();
  }, [key, projectId, date, view, refresh]);
  const visible = result?.key === key ? result : undefined;
  return { data: visible?.data, error: visible?.error ?? "", loading: Boolean(key && !visible),
    retry: () => setAttempt(value => value + 1),
    refresh: () => setRefresh(value => value + 1) };
}
