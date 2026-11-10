"use client";
import { SmartSelect } from "./smart-select";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowUpRight,
  Fuel,
  IndianRupee,
  Users,
  HardHat,
  UserCheck,
  UserX,
  Plus,
  Package,
} from "lucide-react";
import { OperationsOverview } from "./operations-overview";
import { useStore } from "./store";
import { configuredMaterialInventory } from "@/lib/versioned-tracking";
import { statistics } from "@/lib/statistics";
import { displayDate, money, number } from "@/lib/format";
import { ReportingPeriodGate, useReportingPeriod } from "./reporting-period";
import { OverviewHeader } from "./overview-header";
import { Button, PageHeading, Stat } from "./ui";
import {
  defaultMetricSummaries,
  defaultMetricLabel,
  materialMetricIds,
  type DefaultMetricId,
} from "@/lib/default-tracking";
import {
  siteTrackingWorkspace,
  trackingItems,
  workspaceTrackingItems,
} from "@/lib/tracking-workspace";
import { customMetricSummaries } from "@/lib/custom-tracking";
import type { CloudDomain } from "@/lib/supabase/operations";
import { dashboardPresence, dashboardTrend } from "@/lib/dashboard-presence";
import { DashboardEmptySection } from "./dashboard-empty-section";
import { operationsStatistics } from "@/lib/operations-statistics";
import { inRange } from "@/lib/format";
import { projectVersionedEntries } from "@/lib/versioned-tracking";
import { canonicalDashboardTotalId, dashboardTotalOptions, visibleDashboardTotalIds, type DashboardTotalOption } from "@/lib/dashboard-totals";
import { permittedTrackingItems } from "@/lib/tracking-access";
import { useDashboardTotalPreference } from "./dashboard-total-preference";
import { DashboardDailyReport } from "./dashboard-daily-report";
import { useTabMotion } from "./interaction-motion";
import { businessDay } from "@/lib/entry-edit-window";
import { isCalendarDay } from "@/lib/dashboard-date-range";
import { dashboardReportHref, reportDateStorageKey, reportLinkedDate, storedReportDate } from "@/lib/daily-report-navigation";

type DomainStatus = "loading" | "error" | "ready";

function DomainFeedback({
  domain,
  label,
  status,
}: {
  domain: CloudDomain;
  label: string;
  status: DomainStatus;
}) {
  const { cloudDomains, refreshCloudDomain } = useStore();
  if (status === "ready") return null;
  return (
    <div
      className={status === "error" ? "info-note" : "panel loading"}
      role={status === "error" ? "alert" : "status"}
    >
      <p>
        {status === "loading"
          ? `Loading ${label.toLowerCase()}…`
          : `${label} could not be loaded. ${cloudDomains[domain].error}`}
      </p>
      {status === "error" && (
        <Button
          type="button"
          variant="secondary"
          onClick={() => refreshCloudDomain(domain)}
        >
          Retry {label}
        </Button>
      )}
    </div>
  );
}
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
      <Inventory projectId={projectId} />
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
function Inventory({
  projectId,
  recordedOnly = false,
}: {
  projectId: string;
  recordedOnly?: boolean;
}) {
  const { db } = useStore();
  const rows = configuredMaterialInventory(db, projectId).filter(
    (row) => !recordedOnly || row.count > 0,
  );
  return (
    <div className="panel table-scroll">
      <table>
        <thead>
          <tr>
            <th>Material</th>
            <th>Received</th>
            <th>Consumed</th>
            <th>Available</th>
            <th>Unit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.material}:${r.unit}`}>
              <td>
                <strong>
                  {defaultMetricLabel(
                    db,
                    projectId,
                    materialMetricIds[r.material],
                    r.material,
                  )}
                </strong>
              </td>
              <td>
                {!recordedOnly || r.received > 0 ? (
                  number(r.received)
                ) : (
                  <span aria-label="No receipt entries">—</span>
                )}
              </td>
              <td>
                {!recordedOnly || r.consumed > 0 ? (
                  number(r.consumed)
                ) : (
                  <span aria-label="No consumption entries">—</span>
                )}
              </td>
              <td>
                <strong>{number(r.available)}</strong>
              </td>
              <td className="muted">{r.unit || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Dashboard({ projectId }: { projectId: string }) {
  return <Suspense fallback={<div className="panel loading" role="status">Opening Dashboard…</div>}>
    <DashboardTabs key={projectId} projectId={projectId} />
  </Suspense>;
}

function DashboardTabs({ projectId }: { projectId: string }) {
  const { mode, user, workspace } = useStore();
  const params = useSearchParams();
  const actorId = mode === "supabase" ? workspace.authUser?.id ?? "" : user?.id ?? "";
  const storageKey = reportDateStorageKey(mode, actorId, projectId);
  const tab = params.get("tab") === "daily-report" ? "daily" : "overview";
  const urlDate = tab === "daily" ? reportLinkedDate(params, projectId) : null;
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
    if (tab !== "daily") return;
    if (!urlDate) window.history.replaceState(null, "", dashboardReportHref(projectId, reportDate));
    try { window.sessionStorage.setItem(storageKey, reportDate); }
    catch { /* The selected date remains available in this Dashboard visit. */ }
  }, [tab, urlDate, projectId, reportDate, storageKey]);
  const selectTab = (next: "overview" | "daily") => {
    window.history.replaceState(null, "", next === "daily" ? dashboardReportHref(projectId, reportDate) : "/dashboard");
  };
  const selectDate = (next: string) => {
    if (!isCalendarDay(next)) return;
    setSelectedDate(next);
    try { window.sessionStorage.setItem(storageKey, next); }
    catch { /* The selected date remains available in this Dashboard visit. */ }
    window.history.replaceState(null, "", dashboardReportHref(projectId, next));
  };
  const tabsRef = useTabMotion(tab);
  return <div className="dashboard-page">
    <div ref={tabsRef} className="module-tabs" role="tablist" aria-label="Dashboard sections">
      <span className="tab-motion-indicator" aria-hidden="true" />
      <button type="button" role="tab" aria-selected={tab === "overview"} className={tab === "overview" ? "selected" : ""}
        onClick={() => selectTab("overview")}>Overview</button>
      <button type="button" role="tab" aria-selected={tab === "daily"} className={tab === "daily" ? "selected" : ""}
        onClick={() => selectTab("daily")}>Daily report</button>
    </div>
    <div className="tab-motion-body">
      {tab === "overview" ? <DashboardOverview projectId={projectId} /> : <DashboardDailyReport projectId={projectId} date={reportDate} onDateChange={selectDate} />}
    </div>
  </div>;
}

function DashboardOverview({ projectId }: { projectId: string }) {
  const { db, trackingViewMetricIds, trackingMetricIds } = useStore();
  const preference = useDashboardTotalPreference(projectId);
  const options = useMemo(() => dashboardTotalOptions(db, projectId, trackingViewMetricIds ?? trackingMetricIds), [db, projectId, trackingViewMetricIds, trackingMetricIds]);
  const visibleTotalIds = useMemo(() => visibleDashboardTotalIds(options, preference.selected), [options, preference.selected]);
  return (
    <div className="dashboard-overview">
      <OverviewHeader title="Site overview" description="A clear picture of your site, all in one place."
        action={<Link href="/dashboard/totals" className="btn btn-secondary dashboard-customize-action">
          {preference.ready && visibleTotalIds.size === 0 ? "Choose dashboard totals" : "Customize dashboard"}
        </Link>} />
      {preference.error && <div className="info-note" role="alert"><p>{preference.error}</p><Button type="button" variant="secondary" onClick={preference.retry}>Retry</Button></div>}
      {!preference.ready && !preference.error && <p className="hint" role="status">Loading Dashboard totals…</p>}
      <ReportingPeriodGate><DashboardResults projectId={projectId} options={options} visibleTotalIds={preference.ready ? visibleTotalIds : new Set()} totalsReady={preference.ready} /></ReportingPeriodGate>
    </div>
  );
}

function DashboardResults({ projectId, options, visibleTotalIds, totalsReady }: { projectId: string; options: DashboardTotalOption[]; visibleTotalIds: Set<string>; totalsReady: boolean }) {
  const showTotal = (id: string) => totalsReady && visibleTotalIds.has(id);
  const totalLabel = (id: string) => options.find((option) => option.id === id)?.label ?? "";
  const {
    db,
    role,
    readOnly,
    mode,
    selection,
    cloudDomains,
    cloudDailyWork,
    trackingViewMetricIds: viewMetricIds,
    trackingMetricIds,
  } = useStore();
  const { from, to, now, period, outsideBoundary } = useReportingPeriod();
  const [dieselMode, setDieselMode] = useState("litres");
  const [workforceMode, setWorkforceMode] = useState("workforce");
  const s = useMemo(
    () => statistics(db, projectId, from, to),
    [db, projectId, from, to],
  );
  const stock = useMemo(
    () => configuredMaterialInventory(db, projectId),
    [db, projectId],
  );
  const operations = useMemo(
    () => operationsStatistics(db, projectId, from, to),
    [db, projectId, from, to],
  );
  const materialEntries = useMemo(
    () => projectVersionedEntries(db).transactions.filter(
      (row) => row.projectId === projectId && inRange(row.date, from, to),
    ).length,
    [db, projectId, from, to],
  );
  const accountEntries = useMemo(
    () => projectVersionedEntries(db).accounts.filter(
      (row) => row.projectId === projectId && inRange(row.date, from, to),
    ).length,
    [db, projectId, from, to],
  );
  const customMetrics = useMemo(
    () => {
      const visibleItems = new Set(
        workspaceTrackingItems(db, projectId).map((item) => item.id),
      );
      return [
        ...customMetricSummaries(db, projectId, from, to).filter((metric) =>
          visibleItems.has(`custom:${metric.definition.id}`),
        ),
        ...defaultMetricSummaries(db, projectId, from, to),
      ];
    },
    [db, projectId, from, to],
  );
  const presence = useMemo(
    () => dashboardPresence(db, projectId, from, to),
    [db, projectId, from, to],
  );
  const trend = useMemo(
    () => dashboardTrend(s.trend, presence),
    [s.trend, presence],
  );
  const settings = siteTrackingWorkspace(db, projectId);
  const metricText = (id: DefaultMetricId, fallback: string, suffix = "") =>
    settings.defaultMetricOverrides?.some(
      (row) =>
        row.id === id &&
        row.name !== trackingItems.find((item) => item.id === id)?.label,
    )
      ? `${defaultMetricLabel(db, projectId, id)}${suffix ? ` · ${suffix}` : ""}`
      : fallback;
  const groupText = (id: string, fallback: string) =>
    settings.defaultGroupOverrides?.find((row) => row.id === id)?.name ??
    fallback;
  const multi = period.preset === "All time" || from !== to;
  const daily = multi
    ? "Person-days in selected period"
    : "People on selected day";
  const statusFor = (domain: CloudDomain): DomainStatus => {
    if (mode !== "supabase") return "ready";
    const state = cloudDomains[domain];
    if (
      state.organizationId !== selection.companyId ||
      state.projectId !== projectId ||
      state.loading
    )
      return "loading";
    return state.error ? "error" : "ready";
  };
  const costsStatus = statusFor("costs");
  const workforceStatus = statusFor("workforce");
  const materialsStatus = statusFor("materials");
  const customStatus = statusFor("customTracking");
  const visibleItems = permittedTrackingItems(workspaceTrackingItems(db, projectId), viewMetricIds ?? trackingMetricIds);
  const allowedItems = new Set(visibleItems.map((item) => item.id));
  const canOpenMetric = (id: string) => role === "Super Admin" || allowedItems.has(id);
  const workActivityIds = new Set(visibleItems
    .filter((item) => item.group === "Daily Work" && item.id.startsWith("custom:") &&
      db.customTrackingDefinitions.some((definition) => definition.projectId === projectId && definition.id === item.id.slice(7) && definition.status === "Active"))
    .map((item) => item.id));
  const configuredWorkCount = db.customTrackingEntries.filter((row) =>
    row.projectId === projectId && inRange(row.date, from, to) &&
    workActivityIds.has(`custom:${row.definitionId}`),
  ).length;
  const hasOtherOperations = presence.equipment || presence.accounts || presence.issues ||
    presence.steel || presence.concrete;
  const workStatus: DomainStatus =
    mode !== "supabase"
      ? "ready"
      : cloudDailyWork.organizationId !== selection.companyId ||
          cloudDailyWork.projectId !== projectId ||
          cloudDailyWork.loading
        ? "loading"
        : cloudDailyWork.error
          ? "error"
          : "ready";
  const recordedActivity = [
    workforceStatus === "ready" && presence.attendance && allowedItems.has("attendance") && {
      id: "attendance",
      label: defaultMetricLabel(db, projectId, "attendance", "Daily Attendance"),
      href: "/attendance",
      detail: [
        showTotal("workforce:present") && (multi ? `${number(s.present)} present person-${s.present === 1 ? "day" : "days"}` : `${number(s.present)} present`),
        showTotal("workforce:absent") && (multi ? `${number(s.absent)} absent person-${s.absent === 1 ? "day" : "days"}` : `${number(s.absent)} absent`),
      ].filter(Boolean).join(" · "),
    },
    workforceStatus === "ready" && presence.labour && allowedItems.has("labour") && {
      id: "labour",
      label: defaultMetricLabel(db, projectId, "labour", "Labour Count / Day"),
      href: "/labour",
      detail: showTotal("workforce:labour") ? `${number(s.labourers)} ${multi ? "labour person-days" : "labourers"}` : "",
    },
    costsStatus === "ready" && presence.diesel && allowedItems.has("diesel") && {
      id: "diesel",
      label: defaultMetricLabel(db, projectId, "diesel", "Diesel"),
      href: "/diesel",
      detail: showTotal("diesel:filled") ? `${number(s.litres)} L filled` : "",
    },
    workStatus === "ready" && customStatus === "ready" && workActivityIds.size > 0 && (operations.activities + configuredWorkCount) > 0 && {
      id: "work",
      label: groupText("Daily Work", "Work Log"),
      href: "/work-activities",
      detail: `${number(operations.activities + configuredWorkCount)} ${operations.activities + configuredWorkCount === 1 ? "activity" : "activities"}`,
    },
    costsStatus === "ready" && presence.accounts && allowedItems.has("accounts") && {
      id: "accounts",
      label: defaultMetricLabel(db, projectId, "accounts", "Site accounts"),
      href: "/accounts",
      detail: presence.expenses && showTotal("operations:expenses") ? `${number(accountEntries)} entries · ${money(operations.expenses)} expenses` : `${number(accountEntries)} account entries`,
    },
    materialsStatus === "ready" && materialEntries > 0 && canOpenMetric("materials") && ["steel", "cement", "fine-aggregate", "coarse-aggregate"].some((id) => allowedItems.has(id)) && {
      id: "materials",
      label: groupText("Materials", "Materials"),
      href: "/materials",
      detail: `${number(materialEntries)} ${materialEntries === 1 ? "entry" : "entries"}`,
    },
    statusFor("issues") === "ready" && operations.raised > 0 && allowedItems.has("issues") && {
      id: "issues",
      label: defaultMetricLabel(db, projectId, "issues", "Site issues"),
      href: "/issues",
      detail: `${number(operations.raised)} ${operations.raised === 1 ? "issue" : "issues"} raised`,
    },
    ...((customStatus === "ready") ? customMetrics
      .filter((metric) => "definition" in metric && metric.count > 0 && allowedItems.has(`custom:${metric.key.split(":")[0]}`))
      .map((metric) => ({
        id: metric.key,
        label: metric.label,
        href: visibleItems.find((item) => item.id === `custom:${metric.key.split(":")[0]}`)?.href ?? "/dashboard",
        detail: `${number(metric.count)} ${metric.count === 1 ? "entry" : "entries"}`,
      })) : []),
  ].filter((item): item is { id: string; label: string; href: string; detail: string } => Boolean(item));
  const attendanceRecorded = workforceStatus === "ready" && presence.attendance;
  const labourRecorded = workforceStatus === "ready" && presence.labour;
  const workforceAvailable = attendanceRecorded || labourRecorded;
  const workforceDetail = workforceStatus !== "ready"
    ? undefined
    : !workforceAvailable
      ? multi ? "No workforce records for this period." : undefined
      : multi || !attendanceRecorded || !labourRecorded
        ? "Only saved records included"
        : "Employees present + labourers";
  const workforceMax = Math.max(s.present, s.labourers, 1);
  return (
    <>
      {from && to && from > to && (
        <p className="error-message">
          {outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}
        </p>
      )}
      {["workforce:present", "workforce:absent", "workforce:labour", "workforce:combined"].some(showTotal) &&
      <div className="stats-grid dashboard-workforce-stats" aria-label="Workforce summary">
        {showTotal("workforce:present") && <Stat label={totalLabel("workforce:present")}
          value={attendanceRecorded ? number(s.present) : "—"}
          detail={attendanceRecorded ? `${number(s.percentage)}% attendance${allowedItems.has("employees") && allowedItems.has("non-technical-employees") ? ` · ${s.employees} employees` : ""}` : workforceStatus === "ready" ? "Attendance not recorded." : undefined}
          icon={<UserCheck size={17} />} />}
        {showTotal("workforce:absent") && <Stat label={totalLabel("workforce:absent")}
          value={attendanceRecorded ? number(s.absent) : "—"}
          detail={attendanceRecorded ? "Based on saved attendance" : undefined}
          icon={<UserX size={17} />} />}
        {showTotal("workforce:labour") && <Stat label={totalLabel("workforce:labour")}
          value={labourRecorded ? number(s.labourers) : "—"}
          detail={labourRecorded ? daily : workforceStatus === "ready" ? "Labour count not recorded." : undefined}
          icon={<HardHat size={17} />} />}
        {showTotal("workforce:combined") && <Stat label={totalLabel("workforce:combined")}
          value={workforceAvailable ? number(s.workforce) : "—"}
          detail={workforceDetail}
          icon={<Users size={17} />} />}
      </div>}
      <DomainFeedback domain="workforce" label="Workforce" status={workforceStatus} />
      <div className="dashboard-primary-grid">
        {!multi && <section className="panel dashboard-workforce-comparison" aria-labelledby="dashboard-workforce-title">
          <h2 id="dashboard-workforce-title">Workforce on {from === now && to === now ? "site today" : from ? displayDate(from) : "site in this period"}</h2>
          {workforceAvailable ? (
            <div className="dashboard-comparison-bars">
              {presence.attendance && <div className="dashboard-comparison-row"><span>Employees</span><div className="dashboard-comparison-track"><i style={{ width: `${s.present / workforceMax * 100}%` }} /></div><strong>{number(s.present)}</strong></div>}
              {presence.labour && <div className="dashboard-comparison-row"><span>Labourers</span><div className="dashboard-comparison-track"><i style={{ width: `${s.labourers / workforceMax * 100}%` }} /></div><strong>{number(s.labourers)}</strong></div>}
            </div>
          ) : <div className="dashboard-quiet-empty">
            <p>{workforceStatus === "ready" ? "No workforce records for this day." : "Workforce records are unavailable."}</p>
            {workforceStatus === "ready" && (canOpenMetric("attendance") || canOpenMetric("labour")) && <nav className="dashboard-workforce-links" aria-label="Workforce records">
              {canOpenMetric("attendance") && <Link href="/attendance">View attendance</Link>}
              {canOpenMetric("labour") && <Link href="/labour">View labour count</Link>}
            </nav>}
          </div>}
        </section>}
        <section className="panel dashboard-recorded-activity" aria-labelledby="dashboard-activity-title">
          <h2 id="dashboard-activity-title">Recorded activity</h2>
          {recordedActivity.length ? <ul>{recordedActivity.map((item) => <li key={item.id}><Link href={item.href}>{item.label}<ArrowUpRight size={14} aria-hidden="true" /></Link>{item.detail && <span>{item.detail}</span>}</li>)}</ul> :
            <p className="dashboard-quiet-empty">{[costsStatus, workforceStatus, materialsStatus, customStatus, workStatus].some((status) => status === "loading") ? "Loading site activity…" : [costsStatus, workforceStatus, materialsStatus, customStatus, workStatus].some((status) => status === "error") ? "Some site activity is unavailable." : "No activity recorded for this period."}</p>}
        </section>
      </div>
      {db.defaultTrackingEntries.some(
        (entry) => entry.projectId === projectId,
      ) && (
        <p className="hint">
          Standard summaries use compatible field types and units. Other values
          remain in each metric’s history and selected numeric totals; units are
          never converted automatically.
        </p>
      )}
          {costsStatus === "ready" && presence.diesel &&
            (showTotal("diesel:filled") || showTotal("diesel:cost")) && (
            <div className="stats-grid dashboard-diesel-stats">
              {showTotal("diesel:filled") && <Stat label={totalLabel("diesel:filled")}
                value={<>{number(s.litres)} <em>L</em></>}
                detail="Filled into site machinery" icon={<Fuel size={17} />} />}
              {showTotal("diesel:cost") && <Stat label={totalLabel("diesel:cost")}
                value={money(s.cost)} detail={`${money(s.average)} average / L`}
                icon={<IndianRupee size={17} />} />}
            </div>
          )}
          <DomainFeedback domain="costs" label="Costs" status={costsStatus} />
          {multi && ((costsStatus === "ready" && presence.diesel) ||
            (workforceStatus === "ready" && (presence.attendance || presence.labour))) && <div className="charts-grid dashboard-charts">
            {costsStatus === "ready" && presence.diesel && (
              <div className="panel chart-panel">
                <div className="chart-heading">
                  <div>
                    <h2>{metricText("diesel", "Diesel")} trend</h2>
                    <p>
                      {dieselMode === "cost"
                        ? "Refuelling cost in rupees"
                        : "Diesel filled in litres"}
                    </p>
                  </div>
                  <SmartSelect
                    aria-label="Diesel chart metric"
                    value={dieselMode}
                    onChange={(e) => setDieselMode(e.target.value)}
                  >
                    <option value="litres">Filled (L)</option>
                    <option value="cost">Cost (₹)</option>
                  </SmartSelect>
                </div>
                {!presence.diesel ? (
                  <p className="dashboard-chart-empty">
                    No diesel entries in this period.
                  </p>
                ) : (
                  <div className="chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={trend}
                        margin={{ top: 15, right: 14, left: -18, bottom: 0 }}
                      >
                        <CartesianGrid
                          vertical={false}
                          stroke="var(--chart-grid)"
                          strokeDasharray="3 3"
                        />
                        <XAxis
                          dataKey="date"
                          tickFormatter={displayDate}
                          axisLine={false}
                          tickLine={false}
                          fontSize={11}
                          minTickGap={24}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          fontSize={11}
                        />
                        <Tooltip
                          labelFormatter={(v) => displayDate(String(v))}
                          formatter={(v) =>
                            dieselMode === "cost"
                              ? money(Number(v))
                              : `${number(Number(v))} L`
                          }
                        />
                        <Area
                          isAnimationActive={false}
                          name={
                            dieselMode === "cost"
                              ? "Diesel cost"
                              : "Diesel filled"
                          }
                          type="monotone"
                          dataKey={dieselMode}
                          stroke="var(--chart-primary)"
                          strokeWidth={2}
                          fill="var(--chart-grid)"
                          dot={{ r: 3, fill: "var(--chart-primary)" }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            )}
            {workforceStatus === "ready" && (presence.attendance || presence.labour) && (
              <div className="panel chart-panel">
                <div className="chart-heading">
                  <div>
                    <h2>{groupText("Attendance", "Workforce")} trend</h2>
                    <p>Saved employee and labour records by day</p>
                  </div>
                  <SmartSelect
                    aria-label="Workforce chart metric"
                    value={workforceMode}
                    onChange={(e) => setWorkforceMode(e.target.value)}
                  >
                    <option value="workforce">Workforce</option>
                    <option value="technical">Employees</option>
                  </SmartSelect>
                </div>
                {!(workforceMode === "technical"
                  ? presence.attendance
                  : presence.attendance || presence.labour) ? (
                  <p className="dashboard-chart-empty">
                    {workforceMode === "technical"
                      ? "No employee attendance in this period."
                      : "No attendance or labour entries in this period."}
                  </p>
                ) : (
                  <>
                    <div className="chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={trend}
                          margin={{ top: 15, right: 14, left: -18, bottom: 0 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            stroke="var(--chart-grid)"
                            strokeDasharray="3 3"
                          />
                          <XAxis
                            dataKey="date"
                            tickFormatter={displayDate}
                            axisLine={false}
                            tickLine={false}
                            fontSize={11}
                            minTickGap={24}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            fontSize={11}
                            allowDecimals={false}
                          />
                          <Tooltip
                            labelFormatter={(v) => displayDate(String(v))}
                          />
                          <Bar
                            isAnimationActive={false}
                            dataKey="present"
                            name="Employees present"
                            fill="var(--chart-primary)"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={38}
                          />
                          <Bar
                            isAnimationActive={false}
                            dataKey={
                              workforceMode === "technical"
                                ? "absent"
                                : "labour"
                            }
                            name={
                              workforceMode === "technical"
                                ? "Employees absent"
                                : "Labourers"
                            }
                            fill="var(--chart-secondary)"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={38}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="chart-legend">
                      {presence.attendance && (
                        <span>
                          <i />
                          Employees present
                        </span>
                      )}
                      {(workforceMode === "technical"
                        ? presence.attendance
                        : presence.labour) && (
                        <span>
                          <i />
                          {workforceMode === "technical"
                            ? "Employees absent"
                            : "Labourers"}
                        </span>
                      )}
                    </div>
                    {workforceMode === "workforce" && s.workforce === 0 && (
                      <p className="dashboard-chart-empty">
                        Recorded workforce total is 0 in this period.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>}
          {customStatus !== "ready" ? (
            <DomainFeedback
              domain="customTracking"
              label="Custom Tracking"
              status={customStatus}
            />
          ) : customMetrics.some((metric) => metric.count > 0 && canonicalDashboardTotalId(`summary:${metric.key}`) === `summary:${metric.key}` && showTotal(`summary:${metric.key}`)) ? (
            <>
              <div className="section-heading custom-metrics-heading">
                <div>
                  <h2>
                    {customMetrics.some((metric) =>
                      metric.key.startsWith("default:"),
                    )
                      ? "Site metrics"
                      : "Custom site metrics"}
                  </h2>
                  <span>
                    Sum of recorded values · selected dashboard period
                  </span>
                </div>
              </div>
              <div className="stats-grid custom-metric-stats">
                  {customMetrics
                    .filter((metric) => metric.count > 0 && canonicalDashboardTotalId(`summary:${metric.key}`) === `summary:${metric.key}` && showTotal(`summary:${metric.key}`))
                    .map(({ key, label, unit, count, total }) => (
                      <Stat
                        key={key}
                        label={label}
                        value={
                          <>
                            {number(total)} {unit && <em>{unit}</em>}
                          </>
                        }
                        detail={`${count} ${count === 1 ? "entry" : "entries"} · sum · ${period.preset === "All time" ? "all recorded dates" : `${displayDate(from)}${from === to ? "" : ` – ${displayDate(to)}`}`}`}
                      />
                    ))}
                </div>
            </>
          ) : null}
          <OperationsOverview projectId={projectId} from={from} to={to} options={options} visibleTotalIds={totalsReady ? visibleTotalIds : new Set()} />
          {materialsStatus === "ready" && stock.some((row) => presence.materials.has(row.material) && showTotal(`stock:${materialMetricIds[row.material]}:${row.unit}`)) && <div className="section-heading">
            <h2>{groupText("Materials", "Materials")} at a glance</h2>
            {canOpenMetric("inventory") && <Link href="/inventory">
              View inventory <ArrowUpRight size={15} />
            </Link>}
          </div>}
          {materialsStatus !== "ready" ? (
            <DomainFeedback
              domain="materials"
              label="Materials"
              status={materialsStatus}
            />
          ) : !presence.materials.size ? (
            <DashboardEmptySection
              title="Material records"
              message="No material receipts or consumption entries yet."
              href={readOnly || !canOpenMetric("materials") ? undefined : "/materials"}
              action={readOnly || !canOpenMetric("materials") ? undefined : "View material records"}
            />
          ) : !stock.some((row) => presence.materials.has(row.material)) ? (
            <DashboardEmptySection
              title="Material inventory"
              message="Stock calculation is unavailable for the current material templates. Their historical records are preserved."
            />
          ) : stock.some((row) => presence.materials.has(row.material) && showTotal(`stock:${materialMetricIds[row.material]}:${row.unit}`)) ? (
            <div className="stats-grid four stock-stats">
              {stock
                .filter((row) => presence.materials.has(row.material) && showTotal(`stock:${materialMetricIds[row.material]}:${row.unit}`))
                .map((r) => (
                  <Stat
                    key={`${r.material}:${r.unit}`}
                    label={totalLabel(`stock:${materialMetricIds[r.material]}:${r.unit}`)}
                    value={
                      <>
                        {number(r.available)} <em>{r.unit || "—"}</em>
                      </>
                    }
                    detail="Current stock · all dates"
                  />
                ))}
            </div>
          ) : null}
          {materialsStatus === "ready" &&
            presence.materials.size > 0 &&
            stock.some((row) => presence.materials.has(row.material)) && (
              <>
                <div className="section-heading">
                  <h2>Material inventory</h2>
                  {canOpenMetric("materials") && <Link href="/materials">
                    Open material log <ArrowUpRight size={15} />
                  </Link>}
                </div>
                <Inventory projectId={projectId} recordedOnly />
                <p className="hint">
                  — means no entries of that type. Stock uses all recorded
                  dates.
                </p>
              </>
            )}
          {(costsStatus === "ready" && !presence.diesel && canOpenMetric("diesel") ||
            workStatus === "ready" && customStatus === "ready" && hasOtherOperations && !presence.work && configuredWorkCount === 0 && workActivityIds.size > 0) && (
            <div className="dashboard-missing-grid">
              {costsStatus === "ready" && !presence.diesel && canOpenMetric("diesel") && (
                <DashboardEmptySection title="Diesel" message="No entries for this period."
                  href="/diesel" action="View diesel log" />
              )}
              {workStatus === "ready" && customStatus === "ready" && hasOtherOperations && !presence.work &&
                configuredWorkCount === 0 && workActivityIds.size > 0 && (
                  <DashboardEmptySection title={groupText("Daily Work", "Work Log")}
                    message="No work activities for this period." href="/work-activities" action="View Work Log" />
                )}
            </div>
          )}
          {customStatus === "ready" && customMetrics.some((metric) => metric.count === 0 && showTotal(`summary:${metric.key}`)) && (
            <DashboardEmptySection
              title="Metrics without entries"
              message={`No entries in this period for ${customMetrics
                .filter((metric) => metric.count === 0 && showTotal(`summary:${metric.key}`))
                .map((metric) => metric.label)
                .join(", ")}.`}
            />
          )}
    </>
  );
}
