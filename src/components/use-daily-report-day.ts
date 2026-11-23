"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { isCalendarDay } from "@/lib/dashboard-date-range";
import { dashboardReportHref, reportDateStorageKey, reportLinkedDate, storedReportDate } from "@/lib/daily-report-navigation";
import { businessDay } from "@/lib/entry-edit-window";
import { useStore } from "./store";

export function useDailyReportDay(projectId: string, path: "/dashboard" | "/on-site") {
  const { mode, user, workspace } = useStore();
  const actorId = mode === "supabase" ? workspace.authUser?.id ?? "" : user?.id ?? "";
  const params = useSearchParams();
  const storageKey = reportDateStorageKey(mode, actorId, projectId);
  const urlDate = reportLinkedDate(params, projectId);
  const [selectedDate, setSelectedDate] = useState(() => {
    if (urlDate) return urlDate;
    try { return storedReportDate(window.sessionStorage, storageKey, businessDay()); }
    catch { return businessDay(); }
  });
  const date = urlDate ?? selectedDate;
  useEffect(() => {
    if (params.get("tab") === "daily-report" && !urlDate)
      window.history.replaceState(null, "", dashboardReportHref(projectId, date, path));
    try { window.sessionStorage.setItem(storageKey, date); }
    catch { /* Session storage can be disabled. */ }
  }, [params, urlDate, projectId, date, storageKey, path]);
  const selectDate = (next: string) => {
    if (!isCalendarDay(next)) return;
    setSelectedDate(next);
    try { window.sessionStorage.setItem(storageKey, next); }
    catch { /* The selected date remains available in this visit. */ }
    window.history.replaceState(null, "", dashboardReportHref(projectId, next, path));
  };
  return { date, selectDate, actorId };
}
