"use client";

import { Suspense } from "react";
import type { DailyReportActivity } from "@/lib/daily-report";
import { DashboardDailyReport } from "./dashboard-daily-report";
import { useStore } from "./store";
import { useDailyReportDay } from "./use-daily-report-day";
import { useDailySiteData } from "./use-daily-site-data";

export function OnSitePage(props: { projectId: string; hasRegisters: boolean }) {
  return <Suspense fallback={<p className="hint" role="status">Opening On site…</p>}>
    <OnSiteActivity {...props} />
  </Suspense>;
}

function OnSiteActivity({ projectId, hasRegisters }: { projectId: string; hasRegisters: boolean }) {
  const { mode } = useStore();
  const { date, selectDate } = useDailyReportDay(projectId, "/on-site");
  const activity = useDailySiteData<DailyReportActivity>(projectId, date, "card", mode === "supabase");
  return <div className="dashboard-page group-summary-page">
    <DashboardDailyReport projectId={projectId} date={date} onDateChange={selectDate}
      activity={activity.data} totalsReady={mode === "demo" || !!activity.data}
      totalsError={activity.error} onRetry={activity.retry} hasRegisters={hasRegisters} />
  </div>;
}
