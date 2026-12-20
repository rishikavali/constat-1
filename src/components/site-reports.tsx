"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Printer } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { dailyDiaryTitle } from "@/lib/daily-report";
import { reportLinkedDate } from "@/lib/daily-report-navigation";
import { dateInputError } from "@/lib/dashboard-date-range";
import { dailyExpensesScope } from "@/lib/expense-register";
import { displayDate } from "@/lib/format";
import { machineTypeField } from "@/lib/machine-register";
import type { ReportSection } from "@/lib/operational-report";
import { reportingRange, selectedReportingRange, type ReportingPeriod } from "@/lib/reporting-period";
import { isMachineryUsageMeasure, prepareSiteReport, siteReportOptions, type SiteReportOption } from "@/lib/site-reports";
import { useAttendanceRoster } from "./attendance-roster";
import { CloudDomainGate } from "./cloud-domain";
import { DateInput } from "./date-input";
import { exportReport, type ReportFormat } from "./report-export";
import { ReportingDateRange, useReportingPeriod } from "./reporting-period";
import { SmartSelect } from "./smart-select";
import { useStore } from "./store";
import { useStoreChecklistItems } from "./stores-checklist";
import { useDailyMachineryFleet } from "./use-daily-machinery-fleet";
import { fetchDailySiteData, useDailySiteData } from "./use-daily-site-data";
import { Button, Field, SearchInput } from "./ui";

const formats = [
  { id: "pdf", label: "PDF" },
  { id: "xlsx", label: "Excel (.xlsx)" },
  { id: "csv", label: "CSV" },
] as const;

type PreparedReport = NonNullable<ReturnType<typeof prepareSiteReport>>;

export function SiteReports({ projectId }: { projectId: string }) {
  const { db, trackingViewMetricIds, trackingMetricIds, canViewSummaries } = useStore();
  const options = siteReportOptions(db, projectId, trackingViewMetricIds ?? trackingMetricIds, canViewSummaries);
  const linkedDay = reportLinkedDate(useSearchParams(), projectId);
  const [reportId, setReportId] = useState(linkedDay ? "daily" : "");
  const selected = options.find(option => option.id === reportId) ?? options[0];
  if (!selected) return <p className="hint">You don’t have access to any reports for this site.</p>;
  return <div className="site-report-panel">
    {/* Keep the picker available even when a report is loading or needs a retry. */}
    <Field label="Report" className="site-report-selector">
      <SmartSelect aria-label="Report" value={selected.id} onChange={event => setReportId(event.target.value)}>
        {options.map(option => <option key={option.id} value={option.id}>{option.title}</option>)}
      </SmartSelect>
    </Field>
    <CloudDomainGate domains={selected.domains}>
      {selected.id === "store-usage"
        ? <StoreUsageReport option={selected} projectId={projectId} />
        : <ReportConfiguration key={selected.id} option={selected} projectId={projectId}
            initialDay={selected.id === "daily" ? linkedDay : null} />}
    </CloudDomainGate>
  </div>;
}

function StoreUsageReport({ option, projectId }: { option: SiteReportOption; projectId: string }) {
  const lookup = useStoreChecklistItems(projectId);
  if (lookup.loading) return <p className="hint" role="status">Loading store items…</p>;
  if (lookup.error) return <div className="error-message" role="alert">
    <p>{lookup.error}</p>
    <Button variant="secondary" onClick={lookup.retry}>Retry store items</Button>
  </div>;
  return <ReportConfiguration option={option} projectId={projectId} storeItems={lookup.items} />;
}

function ReportConfiguration({ option, projectId, storeItems, initialDay = null }: {
  option: SiteReportOption;
  projectId: string;
  storeItems?: readonly { id: string; name: string }[];
  initialDay?: string | null;
}) {
  const { db, mode, trackingViewMetricIds, trackingMetricIds, canViewSummaries, canViewWorkValues, confirmReportAccess } = useStore();
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const shared = useReportingPeriod();
  const [period, setPeriod] = useState<ReportingPeriod>({ preset: "All time" });
  const [pickedDay, setDay] = useState(initialDay);
  const [search, setSearch] = useState("");
  const [filterId, setFilterId] = useState("");
  const [format, setFormat] = useState<ReportFormat>(option.dates === "day" ? "pdf" : "csv");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const activeExport = useRef<AbortController | null>(null);
  useEffect(() => () => activeExport.current?.abort(), [projectId, canViewSummaries, canViewWorkValues]);
  const needsRoster = option.id === "attendance" && viewIds !== null &&
    !(viewIds.includes("employees") && viewIds.includes("non-technical-employees"));
  const roster = useAttendanceRoster(projectId, needsRoster);
  const needsFleetNames = mode === "supabase" && option.id === "daily-machinery-usage" &&
    viewIds !== null && !viewIds.includes("machinery");
  const fleet = useDailyMachineryFleet(needsFleetNames ? projectId : "");
  const fleetNames = needsFleetNames ? new Map(fleet.machines.map(machine => [machine.id, machine.name])) : undefined;
  const day = pickedDay ?? shared.now;
  const dayError = option.dates === "day" ? dateInputError(day, shared.minimumDate ?? undefined, shared.now) : null;
  const { from, to } = option.dates === "day" ? { from: day, to: day }
    : reportingRange(period, shared.now, shared.minimumDate);
  const shown = from && to && from > to ? selectedReportingRange(period, { from, to }) : { from, to };
  const rangeLabel = shown.from && shown.to ? shown.from === shown.to ? displayDate(shown.from) :
    `${displayDate(shown.from)} – ${displayDate(shown.to)}`
    : shown.from ? `From ${displayDate(shown.from)}` : "All recorded dates";
  const ready = (option.dates === "none" || shared.ready && !dayError) && !roster.loading && !roster.error &&
    (!needsFleetNames || !fleet.loading);
  const cloudDaily = mode === "supabase" && option.id === "daily";
  const daily = useDailySiteData<PreparedReport>(projectId, day, "report", cloudDaily && ready);
  const prepared = cloudDaily ? daily.data : ready ? prepareSiteReport({ db, projectId, viewIds, canViewWorkValues, storeItems, fleetNames,
    attendancePeople: needsRoster ? roster.people : undefined },
    {
      id: option.id, from, to, filterId, search,
      period: option.dates === "none" ? option.id === "employees" ? "Current roster" : "Current list"
        : [period.preset, rangeLabel].join(" · "),
    }, canViewSummaries) : null;

  async function runExport() {
    if (!prepared?.report.recordCount || activeExport.current) return;
    const controller = new AbortController();
    activeExport.current = controller;
    const { signal } = controller;
    setExporting(true);
    setExportError("");
    let printWindow: Window | null = null;
    try {
      if (mode === "supabase" && format === "pdf") {
        printWindow = window.open("", "_blank", "popup");
        if (!printWindow) throw new Error("Allow pop-ups for ConStat to print this report.");
        printWindow.opener = null;
        printWindow.document.body.textContent = "Checking report access…";
        signal.addEventListener("abort", () => printWindow?.close(), { once: true });
      }
      if (mode === "supabase" && !await confirmReportAccess(projectId)) {
        printWindow?.close();
        if (window.location.pathname === "/data") toast.error("Report access changed. Choose an available report or site.");
        return;
      }
      if (signal.aborted) return;
      const latest = cloudDaily
        ? await fetchDailySiteData<PreparedReport>(projectId, day, "report", signal)
        : prepared;
      if (!latest.report.recordCount) throw new Error("No records match this report date.");
      await exportReport(latest.report, format, printWindow ?? undefined, signal);
    } catch (error) {
      printWindow?.close();
      if (!signal.aborted) setExportError(error instanceof Error ? error.message : "Could not export the report.");
    } finally {
      setExporting(false);
      activeExport.current = null;
    }
  }

  return <>
    {option.dates === "day" && <Field label="Report date" className="site-report-date" error={shared.ready ? dayError ?? undefined : undefined}>
      <DateInput label="Report date" value={day} min={shared.minimumDate ?? undefined} max={shared.now}
        error={shared.ready ? dayError ?? undefined : undefined} onChange={setDay} />
    </Field>}
    {option.dates === "range" && <div className="site-report-date">
      <span className="site-report-control-label">Date range</span>
      <ReportingDateRange label="Report" includeToday={false} selection={{ period, setPeriod }} />
    </div>}
    {option.dates !== "day" && <div className="site-report-filters">
      {option.filter && prepared && <Field label={option.filter.name}>
        <SmartSelect aria-label={option.filter.name} value={filterId} onChange={event => setFilterId(event.target.value)}>
          <option value="">{option.filter.all}</option>
          {prepared.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
        </SmartSelect>
      </Field>}
      <div>
        <span className="site-report-control-label">Search</span>
        <SearchInput value={search} onChange={setSearch} placeholder="Search…" ariaLabel="Search report records" />
      </div>
    </div>}
    <Field label="Format">
      <SmartSelect aria-label="Format" value={format} onChange={event => setFormat(event.target.value as ReportFormat)}>
        {formats.filter(item => option.dates !== "day" || item.id === "pdf")
          .map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </SmartSelect>
    </Field>
    <Button type="button" disabled={!prepared?.report.recordCount || exporting} onClick={() => void runExport()}>
      {format === "pdf" ? <Printer size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
      {exporting ? "Exporting…" : format === "pdf" ? "Print / Save as PDF" : "Export report"}
    </Button>
    <div className="site-report-result">
      {exportError && <p className="error-message" role="alert">{exportError}</p>}
      {option.dates !== "none" && !shared.ready && (shared.error ?
        <div className="error-message" role="alert">
          <p>{shared.error}</p>
          <Button variant="secondary" onClick={shared.retry}>Retry date options</Button>
        </div> : <p className="hint" role="status">Loading reporting dates…</p>)}
      {roster.loading && <p className="hint" role="status">Loading employees…</p>}
      {needsFleetNames && fleet.loading && <p className="hint" role="status">Loading machine names…</p>}
      {roster.error && <div className="error-message" role="alert">
        <p>{roster.error}</p>
        <Button variant="secondary" onClick={roster.retry}>Retry employees</Button>
      </div>}
      {daily.loading && <p className="hint" role="status">Loading daily site report…</p>}
      {daily.error && <div className="error-message" role="alert">
        <p>{daily.error}</p>
        <Button variant="secondary" onClick={daily.retry}>Retry report</Button>
      </div>}
      {prepared && <ReportPreview id={option.id} prepared={prepared} />}
    </div>
  </>;
}

function workforcePreviewValue(value: string) {
  if (value === "1 people") return "1 person";
  if (value === "1 workers") return "1 worker";
  return value;
}

function ReportPreview({ id, prepared: { report, totals } }: { id: string; prepared: PreparedReport }) {
  const daily = id === "daily";
  const diary = daily && report.sections.find(section => section.title === dailyDiaryTitle);
  const machines = ["daily", "machinery", "diesel", "daily-machinery-usage"].includes(id)
    ? report.sections.find(section => section.columns.includes(machineTypeField.title) && section.rows.length) : undefined;
  const workforce = (total: PreparedReport["totals"][number]) => ["Present", "Absent", "Labour count"].includes(total.label);
  return <section className="site-report-preview" aria-label="Report preview">
    <h2>{report.title}</h2>
    <dl className="site-report-context">
      <div><dt>Site</dt><dd>{report.site}</dd></div>
      <div><dt>Period</dt><dd>{report.period}</dd></div>
      {report.recordCount !== undefined && <div><dt>Matching records</dt><dd>{report.recordCount}</dd></div>}
      {report.filters?.map(filter => <div key={filter.label}><dt>{filter.label}</dt><dd>{filter.value}</dd></div>)}
    </dl>
    {daily ? <>
      <div className="site-report-daily-summary">
        <ReportTotals title="Workforce" totals={totals.filter(workforce).map(total => ({
          ...total, value: workforcePreviewValue(total.value),
        }))} />
        <ReportTotals title="Machinery usage" totals={totals.filter(isMachineryUsageMeasure)} />
      </div>
      {machines && <MachineReportPreview section={machines} />}
      {diary && <div className="site-report-diary">
        <h3>{diary.title}</h3>
        <dl>
          {diary.columns.map((label, index) => <div key={label}>
            <dt>{label}</dt><dd>{diary.rows[0][index]}</dd>
          </div>)}
        </dl>
      </div>}
      <ReportTotals title="Work executed" totals={totals.filter(total => !workforce(total) && !isMachineryUsageMeasure(total))} />
    </> : <>
      <ReportTotals title="Totals" totals={totals} />
      {id === "accounts" && <p className="hint">{dailyExpensesScope}</p>}
      {machines && <MachineReportPreview section={machines} />}
    </>}
    {!report.recordCount && <p className="hint">No matching records.</p>}
  </section>;
}

function ReportTotals({ title, totals }: { title: string; totals: PreparedReport["totals"] }) {
  if (!totals.length) return null;
  return <div className="site-report-totals">
    <h3>{title}</h3>
    <dl>
      {totals.map(total => <div key={total.key}><dt>{total.label}</dt><dd>{total.value}</dd></div>)}
    </dl>
  </div>;
}

const numericMachineColumns = new Set(["Identification", "Opening meter", "Closing meter", "Quantity", "Amount", "Usage"]);

function MachineReportPreview({ section }: { section: ReportSection }) {
  const rows = section.rows.slice(0, 5);
  return <>
    <div className="site-report-machine-preview" role="region" aria-label={section.title ?? "Machine report records"} tabIndex={0}>
      <table className="workspace-table">
        <thead><tr>{section.columns.map(column => <th key={column} scope="col"
          className={numericMachineColumns.has(column) ? "numeric-column" : undefined}>{column}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, columnIndex) => {
          const column = section.columns[columnIndex];
          return <td key={columnIndex} className={numericMachineColumns.has(column) ? "numeric-column" : undefined}
            data-table-column={column === "Sl. No." ? "serial" : column === "Date" ? "date" : undefined}>{cell}</td>;
        })}</tr>)}</tbody>
      </table>
    </div>
    {section.rows.length > rows.length && <p className="hint">Showing {rows.length} of {section.rows.length} matching records. Export includes all matches.</p>}
  </>;
}
