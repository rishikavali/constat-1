"use client";

import Link from "next/link";
import { useMemo } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { businessDay } from "@/lib/entry-edit-window";
import { dailyReport, dailySiteOperationalReport } from "@/lib/daily-report";
import { dailyRecordHref, datedWorkItemHref } from "@/lib/daily-report-navigation";
import { displayDate, number, shiftDay } from "@/lib/format";
import { machineryUsageEntries, machineryUsageForDate } from "@/lib/machinery-usage";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { useEntryWindow } from "./entry-edit-window";
import { defaultMetricLabel } from "@/lib/default-tracking";
import type { CloudDomain } from "@/lib/supabase/operations";
import { DiaryPhotoGallery } from "./diary-photo-gallery";
import { useStore } from "./store";
import { Button } from "./ui";
import { ExportMenu } from "./report-export";

export function DashboardDailyReport({ projectId, date, onDateChange, visibleTotalIds, totalsReady, totalsError }: {
  projectId: string;
  date: string;
  onDateChange: (date: string) => void;
  visibleTotalIds: ReadonlySet<string>;
  totalsReady: boolean;
  totalsError: string;
}) {
  const { db, mode, selection, cloudDomains, refreshCloudDomain, trackingViewMetricIds, trackingMetricIds, readOnly } = useStore();
  const viewMetricIds = trackingViewMetricIds ?? trackingMetricIds;
  const entryWindow = useEntryWindow(undefined, totalsReady && !readOnly);
  const report = useMemo(() => dailyReport(db, projectId, date, viewMetricIds), [db, projectId, date, viewMetricIds]);
  const show = (id: string) => totalsReady && visibleTotalIds.has(id);
  const showPresent = report.canViewAttendance && show("workforce:present");
  const showAbsent = report.canViewAttendance && show("workforce:absent");
  const showLabour = report.canViewLabour && show("workforce:labour");
  const showWork = report.canViewWork && [...visibleTotalIds].some(id => id.startsWith("work-item:"));
  const showDiary = report.canViewDiary && show("daily:daily-work-notes");
  const showMachinery = report.canViewMachinery && show("machinery-usage:daily");
  const domainStatus = (domain: CloudDomain) => {
    if (mode !== "supabase") return "ready";
    const state = cloudDomains[domain];
    if (state.organizationId !== selection.companyId || state.projectId !== projectId || state.loading) return "loading";
    return state.error ? "error" : "ready";
  };
  const workforceStatus = domainStatus("workforce");
  const workStatus = domainStatus("customTracking");
  const domainMessage = (domain: CloudDomain, status: string, name: string) => status === "loading"
    ? <p className="hint" role="status">Loading {name.toLowerCase()}…</p>
    : status === "error"
      ? <div className="info-note" role="alert"><p>{name} could not be loaded. {cloudDomains[domain].error}</p>
          <Button type="button" variant="secondary" onClick={() => refreshCloudDomain(domain)}>Retry</Button></div>
      : null;
  const workRows = report.workItems.filter(item => show(`work-item:${item.id.slice(7)}`)).flatMap(item => item.totals.map(total => ({
    key: `${item.id}:${total.unit}`, label: item.label, href: item.href, quantity: total.quantity, unit: total.unit,
  })));
  const workLines = (report.diary?.values.works ?? "").split("\n").map(line => line.trim()).filter(Boolean);
  const machineryRows = useMemo(() => machineryUsageForDate(db, projectId, date), [db, projectId, date]);
  const machineryLabel = defaultMetricLabel(db, projectId, "daily-machinery-usage");
  const usedMachineCount = new Set(machineryRows.map(row => row.values.machineId)).size;
  const hasMachinerySheet = useMemo(() => machineryUsageEntries(db, projectId).some(row => row.date === date), [db, projectId, date]);
  const machineryEntryStatus = domainStatus("customTracking");
  const canRecord = (id: string) => !readOnly && !entryWindow.isDateLocked(date) &&
    (trackingMetricIds === null || trackingMetricIds.includes(id));
  const createHref = (path: string) => dailyRecordHref(path, projectId, date, { record: "new" });
  const machinerySheetHref = dailyRecordHref("/daily-machinery-usage", projectId, date, { viewDate: date });
  const workWritable = visibleWorkItems(db, projectId, viewMetricIds).some(item => canRecord(item.id));

  return <section className="panel dashboard-daily-report" aria-labelledby="today-on-site-title">
    <header className="daily-report-header">
      <h1 id="today-on-site-title">On site</h1>
      <div className="daily-report-header-actions">
        <div className="daily-report-date-controls" aria-label="Daily report date">
          <button type="button" className="btn btn-secondary" aria-label="Previous day" onClick={() => onDateChange(shiftDay(date, -1))}><ChevronLeft size={17} /></button>
          <label className="daily-report-date-picker"><CalendarDays size={16} aria-hidden="true" /><span>{displayDate(date)}</span>
            <input type="date" aria-label="Choose report date" value={date} onChange={event => { if (event.target.value) onDateChange(event.target.value); }} /></label>
          <button type="button" className="btn btn-secondary" aria-label="Next day" onClick={() => onDateChange(shiftDay(date, 1))}><ChevronRight size={17} /></button>
          <button type="button" className="btn btn-secondary daily-report-today" onClick={() => onDateChange(businessDay())}>Today</button>
        </div>
        {(report.canViewAttendance || report.canViewLabour || report.canViewWork || report.canViewMachinery || report.canViewDiary) &&
          <ExportMenu pdfOnly label="Daily report PDF" makeReport={() => {
            if (workStatus !== "ready" || ((report.canViewAttendance || report.canViewLabour) && workforceStatus !== "ready"))
              throw new Error("Daily records are still unavailable. Try again after they load.");
            return dailySiteOperationalReport(db, projectId, date, viewMetricIds);
          }} />}
        <Link className="btn btn-secondary daily-report-customize" href="/dashboard/totals?section=daily">Customize</Link>
      </div>
    </header>

    {!totalsReady ? <div className="daily-report-section"><p className="hint" role={totalsError ? "alert" : "status"}>
      {totalsError ? "Dashboard totals could not be loaded. Use Retry below." : "Loading Dashboard totals…"}</p></div> : <>
    {(showPresent || showAbsent || showLabour || showWork || showMachinery) && <div className="daily-report-main">
    {(showPresent || showAbsent || showLabour) && <section className="daily-report-section daily-report-workforce-card" aria-labelledby="daily-report-workforce">
        <h2 id="daily-report-workforce">Workforce</h2>
        {workforceStatus !== "ready" ? domainMessage("workforce", workforceStatus, "Workforce") : <>
          <div className="daily-report-workforce-grid">
            {showPresent && <div><span>Employees present</span><strong aria-label={report.attendance ? undefined : "No attendance recorded"}>{report.attendance ? number(report.attendance.present) : "—"}</strong></div>}
            {showAbsent && <div><span>Employees absent</span><strong aria-label={report.attendance ? undefined : "No attendance recorded"}>{report.attendance ? number(report.attendance.absent) : "—"}</strong></div>}
            {showLabour && <div><span>Labourers</span><strong aria-label={report.labour === null ? "No labour count recorded" : undefined}>{report.labour === null ? "—" : number(report.labour)}</strong></div>}
          </div>
          {(showPresent || showAbsent) && (report.attendance
            ? <Link className="daily-report-text-link" href={dailyRecordHref("/attendance", projectId, date, { viewDate: date })}>View attendance <ChevronRight size={14} aria-hidden="true" /></Link>
            : canRecord("attendance") && <Link className="daily-report-text-link" href={createHref("/attendance")}>Mark attendance</Link>)}
        </>}
      </section>}

    {(showMachinery || showWork) && <div className="daily-report-middle">
    {showWork && (workStatus !== "ready" ? <section className="daily-report-section">{domainMessage("customTracking", workStatus, "Work executed")}</section> :
      <section className="daily-report-section daily-report-compact-section" aria-labelledby="daily-report-work">
        <h2 id="daily-report-work">{date === businessDay() ? "Work executed today" : `Work executed on ${displayDate(date)}`}</h2>
        {workRows.length ? <ul className="dashboard-compact-list dashboard-daily-work-list">{workRows.map(row => <li key={row.key}>
          <Link href={datedWorkItemHref(row.href, projectId, date)}>{row.label}</Link>
          <strong>{number(row.quantity)}</strong><span className="dashboard-quantity-unit">{row.unit}</span>
        </li>)}</ul>
          : <div className="daily-report-empty"><p className="hint">No work quantities recorded for this day.</p>
            {workWritable && <Link className="daily-report-text-link" href={createHref("/work-log")}>Record work</Link>}</div>}
      </section>)}
    {showMachinery && (machineryEntryStatus !== "ready" ? <section className="daily-report-section">{domainMessage("customTracking", machineryEntryStatus, machineryLabel)}</section> :
      <section className="daily-report-section daily-report-compact-section" aria-labelledby="daily-report-machinery">
        <h2 id="daily-report-machinery">{machineryLabel}</h2>
        {!hasMachinerySheet ? <div className="daily-report-empty"><p className="hint">No machinery usage recorded for this day.</p>
          {canRecord("daily-machinery-usage") && <Link className="daily-report-text-link" href={createHref("/daily-machinery-usage")}>Record usage</Link>}</div> : <>
        {usedMachineCount === 0 && <p className="hint">0 machines marked used.</p>}
        {machineryRows.length > 0 && <ul className="dashboard-compact-list">{machineryRows.map(row => <li key={row.id}>
          <Link href={dailyRecordHref("/daily-machinery-usage", projectId, date, { machineId: row.values.machineId })}>{row.values.machineName}</Link><strong>{number(Number(row.values.quantity))} <span className="dashboard-quantity-unit">{row.values.unit === "Hours" ? "h" : "km"}</span></strong>
        </li>)}</ul>}
        <Link className="daily-report-text-link" href={machinerySheetHref}>View usage sheet <ChevronRight size={14} aria-hidden="true" /></Link></>}
      </section>)}
    </div>}
    </div>}
    {showDiary && (workStatus !== "ready" ? <section className="daily-report-section">{domainMessage("customTracking", workStatus, "Work Diary")}</section> :
      <section className="daily-report-section" aria-labelledby="daily-report-diary">
        <h2 id="daily-report-diary">Work Diary</h2>
        {report.diary ? <>
          {workLines.length === 1 && workLines[0].length <= 120 ? <p className="daily-report-diary-inline">{workLines[0]}</p>
            : workLines.length > 0 ? <ol className="work-note-lines">{workLines.map((line, index) => <li key={index}>{line}</li>)}</ol>
            : <p className="hint">No work notes recorded.</p>}
          {report.diary.values.remarks && <div className="daily-report-remarks"><strong>General remarks</strong><p>{report.diary.values.remarks}</p></div>}
          {!!report.diary.diaryPhotos?.length && <div className="daily-report-photos"><strong>Photos of work done</strong>
            <DiaryPhotoGallery photos={report.diary.diaryPhotos} /></div>}
        </> : <div className="daily-report-empty"><p className="hint">No diary entry for this day.</p>
          {canRecord("daily-work-notes") && <Link className="daily-report-text-link" href={createHref("/daily-work-notes")}>Add diary note</Link>}</div>}
      </section>)}
    {!showPresent && !showAbsent && !showLabour && !showMachinery && !showWork && !showDiary &&
      <div className="daily-report-section"><p className="hint">{!report.canViewAttendance && !report.canViewLabour && !report.canViewWork && !report.canViewDiary
        ? "No report sections are available for this site." : "No daily report items selected."}</p>
        <Link className="daily-report-text-link" href="/dashboard/totals?section=daily">Customize Today on site →</Link></div>}
    </>}
  </section>;
}
