"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpRight, Fuel, HardHat, IndianRupee, UserCheck } from "lucide-react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";
import { SmartSelect } from "./smart-select";
import { useStore } from "./store";
import { Stat, Button } from "./ui";
import { MaterialInventoryTable } from "./dashboard-inventory";
import { useReportingPeriod } from "./reporting-period";
import { configuredMaterialInventory } from "@/lib/versioned-tracking";
import { customMetricSummaries } from "@/lib/custom-tracking";
import { defaultMetricLabel, defaultMetricSummaries, materialMetricIds } from "@/lib/default-tracking";
import { dashboardPresence, dashboardTrend } from "@/lib/dashboard-presence";
import { canonicalDashboardTotalId, type DashboardTotalOption } from "@/lib/dashboard-totals";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { workItemTotalsForRange } from "@/lib/work-sheet";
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

const quantityText = (totals: { unit: string; quantity: number }[]) => totals.length
  ? totals.map(row => `${number(row.quantity)}${row.unit ? ` ${row.unit}` : ""}`).join(" · ")
  : "—";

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
    db, role, mode, selection, cloudDomains,
    trackingViewMetricIds, trackingMetricIds,
  } = useStore();
  const { from, to, period, outsideBoundary } = useReportingPeriod();
  const [dieselMode, setDieselMode] = useState<"litres" | "cost">("litres");
  const show = (id: string) => totalsReady && visibleTotalIds.has(id);
  const label = (id: string, fallback: string) => options.find(option => option.id === id)?.label ?? fallback;
  const multi = period.preset === "All time" || from !== to;
  const s = useMemo(() => statistics(db, projectId, from, to), [db, projectId, from, to]);
  const operations = useMemo(() => operationsStatistics(db, projectId, from, to), [db, projectId, from, to]);
  const presence = useMemo(() => dashboardPresence(db, projectId, from, to), [db, projectId, from, to]);
  const trend = useMemo(() => dashboardTrend(s.trend, presence), [s.trend, presence]);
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
  const workforceSeries = [
    show("workforce:present") && presence.attendance && { key: "present", name: "Employees present", color: "var(--chart-primary)" },
    show("workforce:labour") && presence.labour && { key: "labour", name: "Labourers", color: "var(--chart-secondary)" },
    show("workforce:absent") && presence.attendance && { key: "absent", name: "Employees absent", color: "var(--chart-tertiary, var(--chart-secondary))" },
  ].filter((item): item is { key: string; name: string; color: string } => Boolean(item));
  const workforceRecordedDays = [...new Set([...presence.attendanceDates, ...presence.labourDates])];
  const dieselRecordedDays = [...presence.dieselDates];
  const chartDieselMode = show("diesel:filled") ? (show("diesel:cost") ? dieselMode : "litres") : "cost";

  return <div className="dashboard-standing-results">
    {from && to && from > to && <p className="error-message">{outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}</p>}

    {(selectedWorkItems.length > 0 || (workItems.length === 0 && canViewWorkSheet && visibleTotalIds.size > 0)) && <section className="dashboard-standing-section dashboard-work-executed" aria-labelledby="dashboard-work-executed-title">
      <div className="section-heading"><h2 id="dashboard-work-executed-title">Work executed in period</h2>
        {canViewWorkSheet && <Link href="/work-log">Open Work Sheet <ArrowUpRight size={15} /></Link>}</div>
      {customStatus !== "ready" ? <DomainFeedback domain="customTracking" label="Work items" status={customStatus} /> : selectedWorkItems.length ?
        <div className="panel table-scroll"><table><thead><tr><th>Description of work</th><th className="numeric">Quantity executed</th></tr></thead>
          <tbody>{selectedWorkItems.map(item => <tr key={item.id}><td><Link href={item.href}>{item.label}</Link></td>
            <td className="numeric">{quantityText(workItemTotalsForRange(item.definition, db.customTrackingEntries, from, to))}</td></tr>)}</tbody>
        </table></div> : <div className="panel dashboard-standing-empty">No work items yet.</div>}
    </section>}

    {(show("workforce:present") || show("workforce:labour") || show("diesel:filled") || show("diesel:cost")) &&
      <section className="dashboard-standing-section" aria-label="Workforce and diesel totals">
        <div className="stats-grid dashboard-core-stats">
          {workforceStatus !== "ready" && (show("workforce:present") || show("workforce:labour")) &&
            <DomainFeedback domain="workforce" label="Workforce" status={workforceStatus} />}
          {workforceStatus === "ready" && <>
          {show("workforce:present") && <Link href="/attendance" className="dashboard-standing-stat-link"><Stat label={label("workforce:present", "Employees present")}
            value={presence.attendance ? <>{number(s.present)}{multi && <em> person-days</em>}</> : "—"}
            detail={presence.attendance ? "Saved attendance" : "Attendance not recorded."} icon={<UserCheck size={17} />} /></Link>}
          {show("workforce:labour") && <Link href="/labour" className="dashboard-standing-stat-link"><Stat label={label("workforce:labour", "Labourers")}
            value={presence.labour ? <>{number(s.labourers)}{multi && <em> person-days</em>}</> : "—"}
            detail={presence.labour ? "Saved labour count" : "Labour count not recorded."} icon={<HardHat size={17} />} /></Link>}
          </>}
          {costsStatus !== "ready" && (show("diesel:filled") || show("diesel:cost")) &&
            <DomainFeedback domain="costs" label="Diesel" status={costsStatus} />}
          {costsStatus === "ready" && <>
            {show("diesel:filled") && <Link href="/diesel" className="dashboard-standing-stat-link"><Stat
              label={label("diesel:filled", "Diesel filled")}
              value={presence.diesel ? <>{number(s.litres)} <em>L</em></> : "—"}
              detail={presence.diesel ? "Saved diesel entries" : "No diesel entries in this period."}
              icon={<Fuel size={17} />}
            /></Link>}
            {show("diesel:cost") && <Link href="/diesel" className="dashboard-standing-stat-link"><Stat
              label={label("diesel:cost", "Diesel cost")}
              value={presence.diesel ? money(s.cost) : "—"}
              detail={presence.diesel ? "Saved diesel entries" : "No diesel entries in this period."}
              icon={<IndianRupee size={17} />}
            /></Link>}
          </>}
        </div>
      </section>}

    {show("machinery-usage:standing") && <section className="dashboard-standing-section" aria-labelledby="dashboard-machinery-usage-title">
      <div className="section-heading"><h2 id="dashboard-machinery-usage-title">{machineryLabel}</h2><Link href="/daily-machinery-usage">Open usage sheets <ArrowUpRight size={15} /></Link></div>
      {customStatus !== "ready" ? <DomainFeedback domain="customTracking" label={machineryLabel} status={customStatus} /> :
        machineryTotals.length ? <div className="panel table-scroll"><table><thead><tr><th>Machine</th><th className="numeric">Usage in period</th></tr></thead>
          <tbody>{machineryTotals.map(row => <tr key={`${row.machineId}:${row.unit}`}><td><Link href="/daily-machinery-usage">{row.machineName}</Link></td>
            <td className="numeric">{number(row.quantity)} {row.unit === "Hours" ? "h" : "km"}</td></tr>)}</tbody></table></div> :
        <div className="panel dashboard-standing-empty">No machinery usage recorded in this period.</div>}
    </section>}

    {(show("operations:expenses") || show("operations:issues")) &&
      <section className="dashboard-standing-section" aria-label="Site expenses and open issues">
        <div className="stats-grid dashboard-secondary-stats">
          {show("operations:expenses") && (costsStatus !== "ready" ?
            <DomainFeedback domain="costs" label="Expenses" status={costsStatus} /> :
            <Link href="/accounts" className="dashboard-standing-stat-link"><Stat label={label("operations:expenses", "Recorded site expenses")}
              value={presence.expenses ? money(operations.expenses) : "—"}
              detail={presence.expenses ? "Daily Expenses · selected period" : "No expense entries in this period."} /></Link>)}
          {show("operations:issues") && (issuesStatus !== "ready" ?
            <DomainFeedback domain="issues" label="Reports / Issues" status={issuesStatus} /> :
            <Link href="/issues" className="dashboard-standing-stat-link"><Stat label={label("operations:issues", "Open issues")}
              value={number(issueCount)} detail="Open and in progress" /></Link>)}
        </div>
      </section>}

    {selectedStock.length > 0 && <section className="dashboard-standing-section" aria-labelledby="dashboard-material-inventory-title">
      <div className="section-heading"><h2 id="dashboard-material-inventory-title">Material inventory</h2>
        {canViewMaterialLog && <Link href="/materials">Open material log <ArrowUpRight size={15} /></Link>}</div>
      {materialsStatus !== "ready" ? <DomainFeedback domain="materials" label="Materials" status={materialsStatus} /> : recordedStock.length ?
        <MaterialInventoryTable projectId={projectId} recordedOnly selectedIds={visibleTotalIds} rows={stock} /> :
        <div className="panel dashboard-standing-empty">No material receipts or consumption entries yet.</div>}
      {materialsStatus === "ready" && <p className="hint">— means no entries of that type. Stock uses all recorded dates.</p>}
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

    {multi && ((show("diesel:filled") || show("diesel:cost")) && costsStatus === "ready" && presence.diesel ||
      workforceSeries.length > 0 && workforceStatus === "ready") && <section className="dashboard-standing-section dashboard-standing-trends" aria-label="Selected trends">
      <div className="charts-grid dashboard-charts">
        {(show("diesel:filled") || show("diesel:cost")) && costsStatus === "ready" && presence.diesel && <div className="panel chart-panel">
          <div className="chart-heading"><div><h2>Diesel trend</h2><p>{chartDieselMode === "cost" ? "Refuelling cost in rupees" : "Diesel filled in litres"}</p></div>
            {show("diesel:filled") && show("diesel:cost") && <SmartSelect aria-label="Diesel chart metric" value={dieselMode} onChange={event => setDieselMode(event.target.value as "litres" | "cost")}>
              <option value="litres">Filled (L)</option><option value="cost">Cost (₹)</option>
            </SmartSelect>}</div>
          {dieselRecordedDays.length === 1 ? <p className="dashboard-trend-single">One recorded day in this period: {displayDate(dieselRecordedDays[0])}.</p> :
          <div className="chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trend} margin={{ top: 15, right: 14, left: -18, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
            <XAxis dataKey="date" tickFormatter={displayDate} axisLine={false} tickLine={false} fontSize={11} minTickGap={24} />
            <YAxis axisLine={false} tickLine={false} fontSize={11} />
            <Tooltip labelFormatter={value => displayDate(String(value))} formatter={value => chartDieselMode === "cost" ? money(Number(value)) : `${number(Number(value))} L`} />
            <Area isAnimationActive={false} name={chartDieselMode === "cost" ? "Diesel cost" : "Diesel filled"} type="monotone" dataKey={chartDieselMode} stroke="var(--chart-primary)" strokeWidth={2} fill="var(--chart-grid)" dot={{ r: 3, fill: "var(--chart-primary)" }} />
          </AreaChart></ResponsiveContainer></div>}
        </div>}
        {workforceSeries.length > 0 && workforceStatus === "ready" && <div className="panel chart-panel">
          <div className="chart-heading"><div><h2>Workforce trend</h2><p>Saved employee and labour records by day</p></div></div>
          {workforceRecordedDays.length === 1 ? <p className="dashboard-trend-single">One recorded day in this period: {displayDate(workforceRecordedDays[0])}.</p> :
          <div className="chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={trend} margin={{ top: 15, right: 14, left: -18, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
            <XAxis dataKey="date" tickFormatter={displayDate} axisLine={false} tickLine={false} fontSize={11} minTickGap={24} />
            <YAxis axisLine={false} tickLine={false} fontSize={11} allowDecimals={false} />
            <Tooltip labelFormatter={value => displayDate(String(value))} />
            {workforceSeries.map(series => <Bar key={series.key} isAnimationActive={false} dataKey={series.key} name={series.name} fill={series.color} radius={[3, 3, 0, 0]} maxBarSize={38} />)}
          </BarChart></ResponsiveContainer></div>}
        </div>}
      </div>
    </section>}
  </div>;
}
