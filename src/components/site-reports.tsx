"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { dateInputError } from "@/lib/dashboard-date-range";
import { displayDate } from "@/lib/format";
import { machineTypeField } from "@/lib/machine-register";
import type { ReportSection } from "@/lib/operational-report";
import { reportingRange, selectedReportingRange, type ReportingPeriod } from "@/lib/reporting-period";
import { prepareSiteReport, siteReportOptions, type SiteReportOption } from "@/lib/site-reports";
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

export function SiteReports({ projectId }: { projectId: string }) {
  const { db, trackingViewMetricIds, trackingMetricIds, canViewSummaries } = useStore();
  const options = siteReportOptions(db, projectId, trackingViewMetricIds ?? trackingMetricIds, canViewSummaries);
  const [reportId, setReportId] = useState("");
  const selected = options.find(option => option.id === reportId) ?? options[0];
  return <section className="panel site-report-panel" aria-labelledby="site-reports-heading">
    <h2 id="site-reports-heading">Reports</h2>
    {selected ? <>
      <Field label="Report" className="site-report-selector">
        <SmartSelect aria-label="Report" value={selected.id} onChange={event => setReportId(event.target.value)}>
          {options.map(option => <option key={option.id} value={option.id}>{option.title}</option>)}
        </SmartSelect>
      </Field>
      <CloudDomainGate domains={selected.domains}>
        <SelectedReport key={selected.id} option={selected} projectId={projectId} />
      </CloudDomainGate>
    </> : <p className="hint">You don’t have access to any reports for this site.</p>}
  </section>;
}

function SelectedReport({ option, projectId }: { option: SiteReportOption; projectId: string }) {
  const { mode, cloudDailyWork, refreshDailyWork, selection } = useStore();
  if (mode === "supabase" && ["work", "work-activity-types"].includes(option.id)) {
    if (cloudDailyWork.projectId !== projectId || cloudDailyWork.organizationId !== selection.companyId || cloudDailyWork.loading)
      return <p className="hint" role="status">Loading earlier work records…</p>;
    if (cloudDailyWork.error)
      return <div className="error-message" role="alert">
        <p>{cloudDailyWork.error}</p>
        <Button variant="secondary" onClick={refreshDailyWork}>Retry work records</Button>
      </div>;
  }
  return option.id === "store-usage"
    ? <StoreUsageReport option={option} projectId={projectId} />
    : <ReportConfiguration option={option} projectId={projectId} />;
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

function ReportConfiguration({ option, projectId, storeItems }: {
  option: SiteReportOption;
  projectId: string;
  storeItems?: readonly { id: string; name: string }[];
}) {
  const { db, mode, trackingViewMetricIds, trackingMetricIds, canViewSummaries, canViewWorkValues, confirmReportAccess } = useStore();
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const shared = useReportingPeriod();
  const [period, setPeriod] = useState<ReportingPeriod>({ preset: "All time" });
  const [pickedDay, setDay] = useState<string | null>(null);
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
  const daily = useDailySiteData<NonNullable<ReturnType<typeof prepareSiteReport>>>(projectId, day, "report", cloudDaily && ready);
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
        ? await fetchDailySiteData<NonNullable<ReturnType<typeof prepareSiteReport>>>(projectId, day, "report", signal)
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
    <div className="site-report-controls">
      {option.dates === "day" && <Field label="Report date" error={shared.ready ? dayError ?? undefined : undefined}>
        <DateInput label="Report date" value={day} min={shared.minimumDate ?? undefined} max={shared.now}
          error={shared.ready ? dayError ?? undefined : undefined} onChange={setDay} />
      </Field>}
      {option.dates === "range" && <div className="site-report-date">
        <span className="site-report-control-label">Date range</span>
        <ReportingDateRange label="Report" includeToday={false} selection={{ period, setPeriod }} />
      </div>}
      {option.filter && prepared && <Field label={option.filter.name}>
        <SmartSelect aria-label={option.filter.name} value={filterId} onChange={event => setFilterId(event.target.value)}>
          <option value="">{option.filter.all}</option>
          {prepared.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
        </SmartSelect>
      </Field>}
      {option.dates !== "day" && <div>
        <span className="site-report-control-label">Search</span>
        <SearchInput value={search} onChange={setSearch} placeholder="Search…" ariaLabel="Search report records" />
      </div>}
      <Field label="Format">
        <SmartSelect aria-label="Format" value={format} onChange={event => setFormat(event.target.value as ReportFormat)}>
          {formats.filter(item => option.dates !== "day" || item.id === "pdf")
            .map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </SmartSelect>
      </Field>
    </div>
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
    {prepared && <section className="site-report-preview" aria-labelledby="report-preview-heading">
      <h3 id="report-preview-heading">Report preview</h3>
      <dl>
        <div><dt>Report</dt><dd>{prepared.report.title}</dd></div>
        <div><dt>Site</dt><dd>{prepared.report.site}</dd></div>
        <div><dt>Period</dt><dd>{prepared.report.period}</dd></div>
        {prepared.report.filters?.map(filter => <div key={filter.label}><dt>{filter.label}</dt><dd>{filter.value}</dd></div>)}
        <div><dt>Matching records</dt><dd>{prepared.report.recordCount}</dd></div>
        {prepared.totals.map(total => <div key={total.key}><dt>{total.label}</dt><dd>{total.value}</dd></div>)}
      </dl>
      {!prepared.report.recordCount && <p className="hint">No matching records.</p>}
      {["daily", "machinery", "diesel", "daily-machinery-usage"].includes(option.id) && prepared.report.sections
        .filter(section => section.columns.includes(machineTypeField.title) && section.rows.length)
        .map(section => <MachineReportPreview key={section.title ?? option.id} section={section} />)}
    </section>}
    {exportError && <p className="error-message" role="alert">{exportError}</p>}
    <div className="site-report-actions">
      <Button type="button" disabled={!prepared?.report.recordCount || exporting} onClick={() => void runExport()}>
        {exporting ? "Exporting…" : format === "pdf" ? "Print / Save as PDF" : "Export report"}
      </Button>
    </div>
  </>;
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
