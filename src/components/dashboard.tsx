"use client";
import Link from "next/link";
import { Suspense, useLayoutEffect, useMemo, useRef } from "react";
import { Plus, Package } from "lucide-react";
import { useStore } from "./store";
import { DashboardStandingDateRange, DashboardStandingPeriodProvider, ReportingPeriodGate, useReportingPeriod } from "./reporting-period";
import { PageHeading } from "./ui";
import { dashboardTotalOptions, type DashboardTotalOption } from "@/lib/dashboard-totals";
import { visibleDashboardSectionIds } from "@/lib/dashboard-section-preferences";
import { useDashboardTotalPreference } from "./dashboard-total-preference";
import { DashboardDailyReport } from "./dashboard-daily-report";
import { useDashboardRegisterActivity } from "./dashboard-register-activity";
import { DashboardSiteSetup } from "./dashboard-site-setup";
import { DashboardStandingResults } from "./dashboard-standing-results";
import { MaterialInventoryTable } from "./dashboard-inventory";
import { businessDay } from "@/lib/entry-edit-window";
import { useDailyReportDay } from "./use-daily-report-day";
import { siteMaterials } from "@/lib/custom-material";
import { siteMaterialInventory } from "@/lib/versioned-tracking";
import { CloudDomainGate } from "./cloud-domain";
export function InventoryPage({ projectId }: { projectId: string }) {
  const { db, trackingViewMetricIds, trackingMetricIds } = useStore();
  const rows = siteMaterialInventory(db, projectId, siteMaterials(db, projectId, trackingViewMetricIds ?? trackingMetricIds));
  return (
    <>
      <PageHeading
        title="Inventory"
        description="Current stock, calculated from every receipt and consumption record."
        action={
          <Link className="btn btn-primary" href="/tracking-groups/Materials">
            <Plus size={16} />
            Open Materials
          </Link>
        }
      />
      <CloudDomainGate domains={["customTracking"]}>
        {rows.length ? <MaterialInventoryTable rows={rows} /> : <p className="hint">No materials configured.</p>}
      </CloudDomainGate>
      <div className="info-note">
        <Package size={18} />
        <p>
          Stock = total received − total consumed. Update stock by adding or
          editing transactions in the Material Log. Quantities in different
          units are never combined.
        </p>
      </div>
    </>
  );
}
export function Dashboard({ projectId }: { projectId: string }) {
  return <Suspense fallback={<div className="panel loading" role="status">Opening Dashboard…</div>}>
    <DashboardSections key={projectId} projectId={projectId} />
  </Suspense>;
}
function DashboardSections({ projectId }: { projectId: string }) {
  const { db, mode, trackingViewMetricIds, trackingMetricIds } = useStore();
  const preference = useDashboardTotalPreference(projectId);
  const options = useMemo(() => dashboardTotalOptions(db, projectId, trackingViewMetricIds ?? trackingMetricIds), [db, projectId, trackingViewMetricIds, trackingMetricIds]);
  const dailyTotalIds = useMemo(() => visibleDashboardSectionIds(options, preference.record, "daily"), [options, preference.record]);
  const standingTotalIds = useMemo(() => visibleDashboardSectionIds(options, null, "standing"), [options]);
  const { date: reportDate, selectDate, actorId } = useDailyReportDay(projectId, "/dashboard");
  const registerActivity = useDashboardRegisterActivity(projectId, reportDate);
  const site = db.projects.find(project => project.id === projectId);
  const demoCreatedAt = site?.createdAt ? Date.parse(site.createdAt) : NaN;
  // Older browser-local demo sites predate the start-date field. Their saved
  // creation timestamp is the earliest known date for the site.
  const demoStartDate = site?.startDate ||
    (Number.isFinite(demoCreatedAt) ? businessDay(demoCreatedAt) : undefined);
  return <div className="dashboard-page group-summary-page">
    <DashboardSiteSetup projectId={projectId} />
    <DashboardDailyReport projectId={projectId} date={reportDate} onDateChange={selectDate}
      visibleTotalIds={dailyTotalIds} totalsReady={preference.ready} totalsError={preference.error}
      onRetry={preference.retry} registerActivity={registerActivity} />
    <DashboardStandingPeriodProvider key={`${mode}:${actorId}:${projectId}`} actorId={actorId} projectId={projectId} mode={mode} demoStartDate={demoStartDate}>
      <DashboardOverview projectId={projectId} siteLabel={site ? `${site.name} — ${site.location}` : ""}
        options={options} visibleTotalIds={standingTotalIds} />
    </DashboardStandingPeriodProvider>
  </div>;
}
function useStandingHeader() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const header = ref.current;
    const shell = header?.closest<HTMLElement>(".main-shell");
    const topbar = shell?.querySelector<HTMLElement>(":scope > .topbar");
    const projects = shell?.querySelector<HTMLElement>(":scope > .project-bar");
    if (!header || !shell || !topbar || !projects) return;

    // CSS handles sticky positioning. Only change the presentation at the seam.
    let offset = 0;
    const updateDock = () => {
      header.toggleAttribute("data-docked", header.getBoundingClientRect().top <= offset + 0.5);
    };
    const measure = () => {
      const { width, height } = topbar.getBoundingClientRect();
      // The selector moves to its own, potentially wrapping row on smaller screens.
      offset = height + projects.getBoundingClientRect().height;
      shell.style.setProperty("--dashboard-topbar-height", `${height}px`);
      shell.style.setProperty("--dashboard-workspace-height", `${offset}px`);
      shell.style.setProperty("--dashboard-workspace-width", `${width}px`);
      updateDock();
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(topbar);
    resize.observe(projects);
    resize.observe(header.closest(".dashboard-page")!);
    window.addEventListener("scroll", updateDock, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateDock);
      resize.disconnect();
      shell.style.removeProperty("--dashboard-topbar-height");
      shell.style.removeProperty("--dashboard-workspace-height");
      shell.style.removeProperty("--dashboard-workspace-width");
    };
  }, []);
  return ref;
}

function DashboardOverview({ projectId, siteLabel, options, visibleTotalIds }: {
  projectId: string;
  siteLabel: string;
  options: DashboardTotalOption[];
  visibleTotalIds: Set<string>;
}) {
  const reporting = useReportingPeriod();
  const header = useStandingHeader();
  return (
    <div className="dashboard-overview" id="site-standing">
      <header ref={header} className="register-header dashboard-standing-header">
        <PageHeading title="Site standing" hideIcon action={<>
          <span className="dashboard-standing-site muted">{siteLabel}</span>
          {reporting.ready && <div className="register-date-control"><DashboardStandingDateRange showAppliedDates /></div>}
        </>} />
      </header>
      <ReportingPeriodGate><DashboardStandingResults projectId={projectId} options={options} visibleTotalIds={visibleTotalIds} /></ReportingPeriodGate>
    </div>
  );
}
