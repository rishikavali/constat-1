"use client";

import Link from "next/link";
import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { useStore } from "./store";
import { Stat, Button } from "./ui";
import { MaterialInventoryTable } from "./dashboard-inventory";
import { withReportingPeriod } from "@/lib/reporting-period";
import { useReportingPeriod } from "./reporting-period";
import { configuredMaterialInventory } from "@/lib/versioned-tracking";
import { customMetricSummaries } from "@/lib/custom-tracking";
import { defaultMetricLabel, defaultMetricSummaries, materialMetricIds } from "@/lib/default-tracking";
import { dashboardPresence } from "@/lib/dashboard-presence";
import { canonicalDashboardTotalId, type DashboardTotalOption } from "@/lib/dashboard-totals";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { WorkValueTable } from "./work-value-table";
import { operationsStatistics } from "@/lib/operations-statistics";
import { statistics } from "@/lib/statistics";
import { displayDate, money, number } from "@/lib/format";
import { machineryUsageTotals } from "@/lib/machinery-usage";
import type { CloudDomain } from "@/lib/supabase/operations";

type DomainStatus = "loading" | "error" | "ready";

function DomainFeedback({ domain, label, status }: { domain: CloudDomain; label: string; status: DomainStatus }) {
  const { cloudDomains, refreshCloudDomain } = useStore();
  if (status === "ready") return null;
  return <div className={status === "error" ? "info-note" : "panel loading"} role={status === "error" ? "alert" : "status"}>
    <p>{status === "loading" ? `Loading ${label.toLowerCase()}…` : `${label} could not be loaded. ${cloudDomains[domain].error}`}</p>
    {status === "error" && <Button type="button" variant="secondary" onClick={() => refreshCloudDomain(domain)}>Retry {label}</Button>}
  </div>;
}

export function DashboardStandingResults({
  projectId,
  options,
  visibleTotalIds,
  totalsReady,
}: {
  projectId: string;
  options: DashboardTotalOption[];
  visibleTotalIds: Set<string>;
  totalsReady: boolean;
}) {
  const {
    db, role, mode, selection, cloudDomains, canViewWorkValues,
    trackingViewMetricIds, trackingMetricIds,
  } = useStore();
  const { from, to, period, outsideBoundary } = useReportingPeriod();
  const show = (id: string) => totalsReady && visibleTotalIds.has(id);
  const label = (id: string, fallback: string) => options.find(option => option.id === id)?.label ?? fallback;
  const reportHref = (href: string) => withReportingPeriod(href, { ...period, bounds: { from, to } });
  const allDatesHref = (href: string) => withReportingPeriod(href, { preset: "All time" });
  const periodLabel = from === to ? displayDate(to) : from
    ? `${displayDate(from)} – ${displayDate(to)}` : `Through ${displayDate(to)}`;
  const multi = period.preset === "All time" || from !== to;
  const s = useMemo(() => statistics(db, projectId, from, to), [db, projectId, from, to]);
  const operations = useMemo(() => operationsStatistics(db, projectId, from, to), [db, projectId, from, to]);
  const presence = useMemo(() => dashboardPresence(db, projectId, from, to), [db, projectId, from, to]);
  const stock = useMemo(() => configuredMaterialInventory(db, projectId), [db, projectId]);
  const selectedStock = stock.filter(row => show(`stock:${materialMetricIds[row.material]}:${row.unit}`));
  const recordedStock = selectedStock.filter(row => row.count > 0);
  const viewMetricIds = trackingViewMetricIds ?? trackingMetricIds;
  const workItems = useMemo(() => visibleWorkItems(db, projectId, role === "Super Admin" ? null : viewMetricIds), [db, projectId, role, viewMetricIds]);
  const selectedWorkItems = workItems.filter(item => show(`work-item:${item.definition.id}`));
  const canViewWorkSheet = role === "Super Admin" || viewMetricIds?.includes("work-log") === true;
  const canViewMaterialLog = role === "Super Admin" || viewMetricIds?.includes("materials") === true;
  const statusFor = (domain: CloudDomain): DomainStatus => {
    if (mode !== "supabase") return "ready";
    const state = cloudDomains[domain];
    if (state.organizationId !== selection.companyId || state.projectId !== projectId || state.loading) return "loading";
    return state.error ? "error" : "ready";
  };
  const workforceStatus = statusFor("workforce");
  const costsStatus = statusFor("costs");
  const materialsStatus = statusFor("materials");
  const issuesStatus = statusFor("issues");
  const customStatus = statusFor("customTracking");
  const machineryTotals = useMemo(() => machineryUsageTotals(db, projectId, from, to), [db, projectId, from, to]);
  const machineryLabel = defaultMetricLabel(db, projectId, "daily-machinery-usage");
  const issueCount = operations.open + operations.inProgress;
  const numericSummaries = useMemo(() => [
    ...customMetricSummaries(db, projectId, from, to),
    ...defaultMetricSummaries(db, projectId, from, to),
  ], [db, projectId, from, to]);
  const additionalSummaries = numericSummaries.filter(metric =>
    canonicalDashboardTotalId(`summary:${metric.key}`) === `summary:${metric.key}` &&
    show(`summary:${metric.key}`),
  );
  const selectedOtherFixed = ["workforce:absent", "workforce:combined", "operations:equipment", "operations:steel"].some(show);

  return <div className="dashboard-standing-results">
    {visibleTotalIds.size > 0 && <p className="hint dashboard-reporting-period">Reporting period · {periodLabel}</p>}
    {from && to && from > to && <p className="error-message">{outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}</p>}

    {(selectedWorkItems.length > 0 || (workItems.length === 0 && canViewWorkSheet && visibleTotalIds.size > 0)) && <section className="dashboard-standing-section dashboard-work-executed" aria-labelledby="dashboard-work-executed-title">
      <div className="section-heading"><h2 id="dashboard-work-executed-title">{period.preset === "All time" ? "Total work done" : "Work done in selected period"}</h2>
        {canViewWorkSheet && <Link className="dashboard-summary-link" href={reportHref("/work-log")}>Open Work Sheet <ChevronRight size={15} /></Link>}</div>
      {customStatus !== "ready" ? <DomainFeedback domain="customTracking" label="Work items" status={customStatus} /> : selectedWorkItems.length ?
        <WorkValueTable items={selectedWorkItems.map(item => ({ ...item, href: reportHref(item.href) }))} entries={db.customTrackingEntries} rateEvents={db.workItemRateEvents}
          from={from} to={to} canViewValues={canViewWorkValues} canEditRates={false} dashboardSummary />
        : <div className="panel dashboard-standing-empty">No work items yet.</div>}
    </section>}

    {(show("workforce:present") || show("workforce:labour") || show("diesel:filled") || show("diesel:cost")) &&
      <section className="dashboard-standing-section" aria-label="Workforce and diesel totals">
        <div className="stats-grid dashboard-core-stats">
          {workforceStatus !== "ready" && (show("workforce:present") || show("workforce:labour")) &&
            <DomainFeedback domain="workforce" label="Workforce" status={workforceStatus} />}
          {workforceStatus === "ready" && <>
          {show("workforce:present") && <Link href={reportHref("/attendance")} className="dashboard-standing-stat-link"><Stat label={label("workforce:present", "Employees present")}
            value={presence.attendance ? <>{number(s.present)}{multi && <em> person-days</em>}</> : <span aria-label="Attendance not recorded">—</span>} /></Link>}
          {show("workforce:labour") && <Link href={reportHref("/labour")} className="dashboard-standing-stat-link"><Stat label={label("workforce:labour", "Labourers")}
            value={presence.labour ? <>{number(s.labourers)}{multi && <em> person-days</em>}</> : <span aria-label="Labour count not recorded">—</span>} /></Link>}
          </>}
          {costsStatus !== "ready" && (show("diesel:filled") || show("diesel:cost")) &&
            <DomainFeedback domain="costs" label="Diesel" status={costsStatus} />}
          {costsStatus === "ready" && <>
            {show("diesel:filled") && <Link href={reportHref("/diesel")} className="dashboard-standing-stat-link"><Stat
              label={label("diesel:filled", "Diesel filled")}
              value={presence.diesel ? <>{number(s.litres)} <em>L</em></> : <span aria-label="No diesel entries in this period">—</span>}
            /></Link>}
            {show("diesel:cost") && <Link href={reportHref("/diesel")} className="dashboard-standing-stat-link"><Stat
              label={label("diesel:cost", "Diesel cost")}
              value={presence.diesel ? money(s.cost) : <span aria-label="No diesel entries in this period">—</span>}
            /></Link>}
          </>}
        </div>
      </section>}

    {(show("machinery-usage:standing") || show("operations:expenses") || show("operations:issues")) &&
      <div className="dashboard-standing-resources">
        {show("machinery-usage:standing") && <section className="dashboard-standing-section" aria-labelledby="dashboard-machinery-usage-title">
          <div className="section-heading"><h2 id="dashboard-machinery-usage-title">{machineryLabel}</h2></div>
          {customStatus !== "ready" ? <DomainFeedback domain="customTracking" label={machineryLabel} status={customStatus} /> :
            machineryTotals.length ? <ul className="dashboard-compact-list dashboard-standing-machine-list">{machineryTotals.map(row =>
              <li key={`${row.machineId}:${row.unit}`}><Link href={reportHref(`/daily-machinery-usage?machineId=${encodeURIComponent(row.machineId)}`)}>{row.machineName}<ChevronRight size={14} aria-hidden="true" /></Link>
                <strong>{number(row.quantity)} <span className="dashboard-quantity-unit">{row.unit === "Hours" ? "h" : "km"}</span></strong></li>)}</ul> :
              <p className="hint">No machinery usage recorded in this period.</p>}
          {customStatus === "ready" && <Link className="daily-report-text-link" href={reportHref("/daily-machinery-usage")}>Open usage records <ChevronRight size={14} aria-hidden="true" /></Link>}
        </section>}
        {show("operations:expenses") && <section className="dashboard-standing-section" aria-label="Site expenses">
          {costsStatus !== "ready" ? <DomainFeedback domain="costs" label="Expenses" status={costsStatus} /> :
            <Link href={reportHref("/accounts")} className="dashboard-resource-link"><span>{label("operations:expenses", "Recorded site expenses")}</span>
              <strong>{presence.expenses ? money(operations.expenses) : "— No expense entries in this period"}</strong></Link>}
        </section>}
        {show("operations:issues") && <section className="dashboard-standing-section" aria-label="Currently open issues">
          {issuesStatus !== "ready" ? <DomainFeedback domain="issues" label="Site issues" status={issuesStatus} /> :
            <Link href={allDatesHref("/issues?status=Open")} className="dashboard-resource-link"><span>Currently open issues</span>
              <strong>{number(issueCount)} <ChevronRight size={14} aria-hidden="true" /></strong></Link>}
        </section>}
      </div>}

    {selectedStock.length > 0 && <section className="dashboard-standing-section" aria-labelledby="dashboard-material-inventory-title">
      <div className="section-heading"><h2 id="dashboard-material-inventory-title">Material inventory</h2>
        {canViewMaterialLog && <Link className="dashboard-summary-link" href={allDatesHref("/materials")}>Open material log <ChevronRight size={15} /></Link>}</div>
      <p className="hint">Stock · all recorded dates</p>
      {materialsStatus !== "ready" ? <DomainFeedback domain="materials" label="Materials" status={materialsStatus} /> : recordedStock.length ?
        <MaterialInventoryTable projectId={projectId} recordedOnly selectedIds={visibleTotalIds} rows={stock} /> :
        <div className="panel dashboard-standing-empty">No material receipts or consumption entries yet.</div>}
      {materialsStatus === "ready" && <p className="hint">— means no entries of that type.</p>}
    </section>}

    {(selectedOtherFixed || additionalSummaries.length > 0) && <section className="dashboard-standing-section dashboard-additional-totals" aria-labelledby="dashboard-additional-totals-title">
      <div className="section-heading"><h2 id="dashboard-additional-totals-title">Other selected totals</h2></div>
      <div className="stats-grid dashboard-stats">
        {show("workforce:absent") && workforceStatus === "ready" && <Stat label={label("workforce:absent", "Employees absent")}
          value={presence.attendance ? <>{number(s.absent)}{multi && <em> person-days</em>}</> : "—"} />}
        {show("workforce:combined") && workforceStatus === "ready" && <Stat label={label("workforce:combined", "Recorded workforce")}
          value={presence.attendance || presence.labour ? <>{number(s.workforce)}{multi && <em> person-days</em>}</> : "—"} />}
        {show("operations:equipment") && materialsStatus === "ready" && <Stat label={label("operations:equipment", "Equipment usage")}
          value={presence.equipment ? number(operations.used) : "—"}
          detail={presence.equipment ? multi ? "Equipment-days marked used" : "Items marked used" : "No equipment usage recorded."} />}
        {show("operations:steel") && materialsStatus === "ready" && <Stat label={label("operations:steel", "Steel consumed")}
          value={presence.steel ? <>{number(operations.steel)} <em>tonnes</em></> : "—"} />}
        {customStatus === "ready" && additionalSummaries.map(metric => <Stat key={metric.key} label={metric.label}
          value={metric.count ? <>{number(metric.total)} {metric.unit && <em>{metric.unit}</em>}</> : "—"}
          detail={metric.count ? `${metric.count} ${metric.count === 1 ? "entry" : "entries"} · selected period` : "No entries in this period."} />)}
      </div>
      {customStatus !== "ready" && additionalSummaries.length > 0 && <DomainFeedback domain="customTracking" label="Configured totals" status={customStatus} />}
    </section>}

  </div>;
}
