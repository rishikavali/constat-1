"use client";

import { useMemo } from "react";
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
import { workspaceTrackingItems } from "@/lib/tracking-workspace";
import { WorkValueTable } from "./work-value-table";
import { operationsStatistics } from "@/lib/operations-statistics";
import { statistics } from "@/lib/statistics";
import { money, number } from "@/lib/format";
import { machineryOverviewRows, machineryUsageTotals, machineryUsageUnitLabel } from "@/lib/machinery-usage";
import { machineIdentity, machineRegisterValue } from "@/lib/machine-register";
import { useSiteMachineRecords } from "./use-site-machine-records";
import { useDailyMachineryFleet } from "./use-daily-machinery-fleet";
import { DashboardMachineTable } from "./dashboard-machine-table";
import { SummaryMeasure, SummarySection } from "./summary-register-link";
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
  const machines = useSiteMachineRecords(projectId);
  const { from, to, period, outsideBoundary } = useReportingPeriod();
  const show = (id: string) => totalsReady && visibleTotalIds.has(id);
  const label = (id: string, fallback: string) => options.find(option => option.id === id)?.label ?? fallback;
  const reportHref = (href: string) => withReportingPeriod(href, { ...period, bounds: { from, to } });
  const allDatesHref = (href: string) => withReportingPeriod(href, { preset: "All time" });
  const multi = period.preset === "All time" || from !== to;
  const s = useMemo(() => statistics(db, projectId, from, to), [db, projectId, from, to]);
  const operations = useMemo(() => operationsStatistics(db, projectId, from, to), [db, projectId, from, to]);
  const presence = useMemo(() => dashboardPresence(db, projectId, from, to), [db, projectId, from, to]);
  const stock = useMemo(() => configuredMaterialInventory(db, projectId), [db, projectId]);
  const selectedStock = stock.filter(row => show(`stock:${materialMetricIds[row.material]}:${row.unit}`));
  const recordedStock = selectedStock.filter(row => row.count > 0);
  const viewMetricIds = trackingViewMetricIds ?? trackingMetricIds;
  const needsFleetNames = mode === "supabase" && show("machinery-usage:standing") &&
    viewMetricIds?.includes("daily-machinery-usage") && !viewMetricIds.includes("machinery");
  const fleet = useDailyMachineryFleet(needsFleetNames ? projectId : "");
  const fleetNames = new Map(fleet.machines.map(machine => [machine.id, machine.name]));
  const workItems = useMemo(() => visibleWorkItems(db, projectId, role === "Super Admin" ? null : viewMetricIds), [db, projectId, role, viewMetricIds]);
  const selectedWorkItems = workItems.filter(item => show(`work-item:${item.definition.id}`));
  const canViewWorkSheet = role === "Super Admin" || viewMetricIds?.includes("work-log") === true;
  const canViewMaterialLog = role === "Super Admin" || viewMetricIds?.includes("materials") === true;
  const linkedMaterials = workspaceTrackingItems(db, projectId).filter(item =>
    viewMetricIds === null || viewMetricIds.includes(item.id));
  const materialRecordsHref = (name: string) => {
    const register = linkedMaterials.find(item => item.id === materialMetricIds[name]);
    if (register) return allDatesHref(register.href);
    return canViewMaterialLog ? allDatesHref(`/materials?material=${encodeURIComponent(name)}`) : undefined;
  };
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
  const machineryTotals = useMemo(() => machineryOverviewRows([], machineryUsageTotals(db, projectId, from, to)), [db, projectId, from, to]);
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
    {from && to && from > to && <p className="error-message">{outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}</p>}

    {(selectedWorkItems.length > 0 || (workItems.length === 0 && canViewWorkSheet && visibleTotalIds.size > 0)) && <SummarySection id="dashboard-work-executed-title"
      label={period.preset === "All time" ? "Total work done" : "Work done in selected period"} href={canViewWorkSheet ? reportHref("/work-log") : undefined}>
      {customStatus !== "ready" ? <DomainFeedback domain="customTracking" label="Work items" status={customStatus} /> : selectedWorkItems.length ?
        <WorkValueTable items={selectedWorkItems.map(item => ({ ...item, href: reportHref(item.href) }))} entries={db.customTrackingEntries} rateEvents={db.workItemRateEvents}
          from={from} to={to} canViewValues={canViewWorkValues} canEditRates={false} dashboardSummary linkRows />
        : <p className="hint">No work items yet.</p>}
    </SummarySection>}

    {(show("workforce:present") || show("workforce:labour") || show("diesel:filled") || show("diesel:cost")) &&
      <section className="dashboard-core-stats" aria-label="Workforce and diesel totals">
          {workforceStatus !== "ready" && (show("workforce:present") || show("workforce:labour")) &&
            <DomainFeedback domain="workforce" label="Workforce" status={workforceStatus} />}
          {workforceStatus === "ready" && <>
          {show("workforce:present") && <SummarySection href={reportHref("/attendance")} label={label("workforce:present", "Employees present")}>
            <SummaryMeasure value={presence.attendance ? number(s.present) : <span aria-label="Attendance not recorded">—</span>}
              unit={presence.attendance && multi ? "person-days" : undefined} />
          </SummarySection>}
          {show("workforce:labour") && <SummarySection href={reportHref("/labour")} label={label("workforce:labour", "Labourers")}>
            <SummaryMeasure value={presence.labour ? number(s.labourers) : <span aria-label="Labour count not recorded">—</span>}
              unit={presence.labour && multi ? "person-days" : undefined} />
          </SummarySection>}
          </>}
          {costsStatus !== "ready" && (show("diesel:filled") || show("diesel:cost")) &&
            <DomainFeedback domain="costs" label="Diesel" status={costsStatus} />}
          {costsStatus === "ready" && <>
          {show("diesel:filled") && <SummarySection href={reportHref("/diesel")} label={label("diesel:filled", "Diesel filled")}>
            <SummaryMeasure value={presence.diesel ? number(s.litres) : <span aria-label="No diesel entries in this period">—</span>}
              unit={presence.diesel ? "L" : undefined} />
          </SummarySection>}
          {show("diesel:cost") && <SummarySection href={reportHref("/diesel")} label={label("diesel:cost", "Diesel cost")}>
            <SummaryMeasure value={presence.diesel ? money(s.cost) : <span aria-label="No diesel entries in this period">—</span>} />
          </SummarySection>}
          </>}
      </section>}

    {show("machinery-usage:standing") && <SummarySection id="dashboard-machinery-usage-title" label={machineryLabel}
      href={customStatus === "ready" ? reportHref("/daily-machinery-usage") : undefined}>
      {customStatus !== "ready" ? <DomainFeedback domain="customTracking" label={machineryLabel} status={customStatus} /> :
        needsFleetNames && fleet.loading ? <p className="hint" role="status">Loading machine names…</p> :
        machineryTotals.length ? <DashboardMachineTable rows={machineryTotals.map(row => ({
          id: row.id,
          name: machineIdentity(machines.get(row.id)?.values, row.name, fleetNames.get(row.id)).name,
          type: machineRegisterValue(machines.get(row.id)?.values, "type"),
          usage: row.totals.map(total => ({ quantity: total.quantity === null ? "—" : number(total.quantity, 6),
            unit: machineryUsageUnitLabel(total.unit) })),
          href: reportHref(`/daily-machinery-usage?machineId=${encodeURIComponent(row.id)}`),
        }))} /> : <p className="hint">No machinery usage recorded in this period.</p>}
    </SummarySection>}
    {show("operations:expenses") && <SummarySection label={label("operations:expenses", "Recorded site expenses")}
      href={costsStatus === "ready" ? reportHref("/accounts") : undefined}>
      {costsStatus !== "ready" ? <DomainFeedback domain="costs" label="Expenses" status={costsStatus} /> :
        presence.expenses ? <SummaryMeasure value={money(operations.expenses)} /> : <p className="hint">No expense entries in this period.</p>}
    </SummarySection>}
    {show("operations:issues") && <SummarySection label="Currently open issues" href={issuesStatus === "ready" ? allDatesHref("/issues?status=Open") : undefined}>
      {issuesStatus !== "ready" ? <DomainFeedback domain="issues" label="Site issues" status={issuesStatus} /> : <SummaryMeasure value={number(issueCount)} />}
    </SummarySection>}

    {selectedStock.length > 0 && <SummarySection id="dashboard-material-inventory-title" label="Material inventory"
      href={canViewMaterialLog ? allDatesHref("/materials") : undefined}>
      <p className="hint">Stock · all recorded dates</p>
      {materialsStatus !== "ready" ? <DomainFeedback domain="materials" label="Materials" status={materialsStatus} /> : recordedStock.length ?
        <MaterialInventoryTable projectId={projectId} recordedOnly selectedIds={visibleTotalIds} rows={stock} summary
          recordHref={materialRecordsHref} /> :
        <p className="hint">No material receipts or consumption entries yet.</p>}
      {materialsStatus === "ready" && <p className="hint">— means no entries of that type.</p>}
    </SummarySection>}

    {(selectedOtherFixed || additionalSummaries.length > 0) && <SummarySection className="dashboard-additional-totals" id="dashboard-additional-totals-title" label="Other selected totals">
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
    </SummarySection>}

  </div>;
}
