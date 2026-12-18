"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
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
  const access = useSearchParams().get("access");
  const accessMessage = access === "summary" ? "You don’t have access to that dashboard or summary."
    : access === "user-management" ? "Only a company Super Admin can manage users." : null;
  const { date, selectDate } = useDailyReportDay(projectId, "/on-site");
  const activity = useDailySiteData<DailyReportActivity>(projectId, date, "card", mode === "supabase");
  return <div className="dashboard-page group-summary-page">
    {accessMessage && <p className="info-note" role="status">{accessMessage}</p>}
    <DashboardDailyReport projectId={projectId} date={date} onDateChange={selectDate}
      activity={activity.data} totalsReady={mode === "demo" || !!activity.data}
      totalsError={activity.error} onRetry={activity.retry} onRecordingSaved={activity.refresh} hasRegisters={hasRegisters} />
  </div>;
}
