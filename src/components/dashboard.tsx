"use client";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, Package } from "lucide-react";
import { useStore } from "./store";
import { DashboardStandingDateRange, DashboardStandingPeriodProvider, ReportingPeriodGate, useReportingPeriod } from "./reporting-period";
import { Button, PageHeading } from "./ui";
import { dashboardTotalOptions, type DashboardTotalOption } from "@/lib/dashboard-totals";
import { visibleDashboardSectionIds } from "@/lib/dashboard-section-preferences";
import { useDashboardTotalPreference } from "./dashboard-total-preference";
import { DashboardDailyReport } from "./dashboard-daily-report";
import { DashboardStandingResults } from "./dashboard-standing-results";
import { MaterialInventoryTable } from "./dashboard-inventory";
import { businessDay } from "@/lib/entry-edit-window";
import { isCalendarDay } from "@/lib/dashboard-date-range";
import { dashboardReportHref, reportDateStorageKey, reportLinkedDate, storedReportDate } from "@/lib/daily-report-navigation";
export function InventoryPage({ projectId }: { projectId: string }) {
  const { db } = useStore();
  return (
    <>
      <PageHeading
        title="Inventory"
        description="Current stock, calculated from every receipt and consumption record."
        action={
          <Link className="btn btn-primary" href="/materials">
            <Plus size={16} />
            Add transaction
          </Link>
        }
      />
      <MaterialInventoryTable projectId={projectId} />
      <div className="info-note">
        <Package size={18} />
        <p>
          Stock = total received − total consumed. Update stock by adding or
          editing transactions in the Material Log. Quantities in different
          units are never combined.
        </p>
      </div>
      <p className="hint">
        {db.transactions.filter((r) => r.projectId === projectId).length}{" "}
        material transactions in this project.
      </p>
    </>
  );
}
export function Dashboard({ projectId }: { projectId: string }) {
  return <Suspense fallback={<div className="panel loading" role="status">Opening Dashboard…</div>}>
    <DashboardSections key={projectId} projectId={projectId} />
  </Suspense>;
}
function DashboardSections({ projectId }: { projectId: string }) {
  const { db, mode, user, workspace, trackingViewMetricIds, trackingMetricIds } = useStore();
  const preference = useDashboardTotalPreference(projectId);
  const options = useMemo(() => dashboardTotalOptions(db, projectId, trackingViewMetricIds ?? trackingMetricIds), [db, projectId, trackingViewMetricIds, trackingMetricIds]);
  const dailyTotalIds = useMemo(() => visibleDashboardSectionIds(options, preference.record, "daily"), [options, preference.record]);
  const standingTotalIds = useMemo(() => visibleDashboardSectionIds(options, preference.record, "standing"), [options, preference.record]);
  const params = useSearchParams();
  const actorId = mode === "supabase" ? workspace.authUser?.id ?? "" : user?.id ?? "";
  const storageKey = reportDateStorageKey(mode, actorId, projectId);
  const urlDate = reportLinkedDate(params, projectId);
  const [selectedDate, setSelectedDate] = useState(() => {
    if (urlDate) return urlDate;
    if (typeof window !== "undefined") {
      try { return storedReportDate(window.sessionStorage, storageKey, businessDay()); }
      catch { /* Session storage can be disabled. */ }
    }
    return businessDay();
  });
  const reportDate = urlDate ?? selectedDate;
  useEffect(() => {
    if (params.get("tab") === "daily-report" && !urlDate)
      window.history.replaceState(null, "", dashboardReportHref(projectId, reportDate));
    try { window.sessionStorage.setItem(storageKey, reportDate); }
    catch { /* The selected date remains available in this Dashboard visit. */ }
  }, [params, urlDate, projectId, reportDate, storageKey]);
  const selectDate = (next: string) => {
    if (!isCalendarDay(next)) return;
    setSelectedDate(next);
    try { window.sessionStorage.setItem(storageKey, next); }
    catch { /* The selected date remains available in this Dashboard visit. */ }
    window.history.replaceState(null, "", dashboardReportHref(projectId, next));
  };
  const demoProject = db.projects.find((project) => project.id === projectId);
  const demoCreatedAt = demoProject?.createdAt ? Date.parse(demoProject.createdAt) : NaN;
  // Older browser-local demo sites predate the start-date field. Their saved
  // creation timestamp is the earliest known date for the site.
  const demoStartDate = demoProject?.startDate ||
    (Number.isFinite(demoCreatedAt) ? businessDay(demoCreatedAt) : undefined);
  return <div className="dashboard-page">
    <DashboardDailyReport projectId={projectId} date={reportDate} onDateChange={selectDate}
      visibleTotalIds={dailyTotalIds} totalsReady={preference.ready} totalsError={preference.error} />
    <DashboardStandingPeriodProvider key={`${mode}:${actorId}:${projectId}`} actorId={actorId} projectId={projectId} mode={mode} demoStartDate={demoStartDate}>
      <DashboardOverview projectId={projectId} options={options} visibleTotalIds={standingTotalIds} preference={preference} />
    </DashboardStandingPeriodProvider>
  </div>;
}
function DashboardOverview({ projectId, options, visibleTotalIds, preference }: {
  projectId: string;
  options: DashboardTotalOption[];
  visibleTotalIds: Set<string>;
  preference: ReturnType<typeof useDashboardTotalPreference>;
}) {
  const reporting = useReportingPeriod();
  return (
    <div className="dashboard-overview" id="site-standing">
      <header className="dashboard-standing-header">
        <h1>Site standing</h1>
      </header>
      <div className="dashboard-standing-toolbar">
        {reporting.ready && <><DashboardStandingDateRange /><span className="dashboard-standing-action-divider" aria-hidden="true" /></>}
        <Link href="/dashboard/totals?section=standing" className="btn btn-secondary dashboard-customize-action">Customize</Link>
      </div>
      {preference.error && <div className="info-note" role="alert"><p>{preference.error}</p><Button type="button" variant="secondary" onClick={preference.retry}>Retry</Button></div>}
      {!preference.ready && !preference.error && <p className="hint" role="status">Loading Dashboard totals…</p>}
      <ReportingPeriodGate><DashboardStandingResults projectId={projectId} options={options} visibleTotalIds={preference.ready ? visibleTotalIds : new Set()} totalsReady={preference.ready} /></ReportingPeriodGate>
    </div>
  );
}
