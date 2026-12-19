"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, NotebookPen, Truck, Users } from "lucide-react";
import { businessDay } from "@/lib/entry-edit-window";
import { dateInputError } from "@/lib/dashboard-date-range";
import { dailyReportActivity, type DailyReportActivity } from "@/lib/daily-report";
import { dailyRecordHref, dailyReportPreviewHref, datedWorkItemHref } from "@/lib/daily-report-navigation";
import { displayDate, number, shiftDay } from "@/lib/format";
import { siteReportOptions } from "@/lib/site-reports";
import { DashboardMachineTable } from "./dashboard-machine-table";
import { DashboardRegisterActivity, type useDashboardRegisterActivity } from "./dashboard-register-activity";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { useEntryWindow } from "./entry-edit-window";
import { defaultMetricLabel } from "@/lib/default-tracking";
import type { CloudDomain } from "@/lib/supabase/operations";
import { DiaryPhotoGallery } from "./diary-photo-gallery";
import { useReportingPeriod } from "./reporting-period";
import { DailyReportRecording } from "./daily-report-recording";
import { useStore, type DailyRecordingMetric } from "./store";
import { SummaryMeasure } from "./summary-register-link";
import { Button, IconTile, PageHeading } from "./ui";

export function DashboardDailyReport({ projectId, date, onDateChange, visibleTotalIds, totalsReady, totalsError,
  activity, onRetry, onRecordingSaved, hasRegisters = true, registerActivity }: {
  projectId: string;
  date: string;
  onDateChange: (date: string) => void;
  visibleTotalIds?: ReadonlySet<string>;
  totalsReady: boolean;
  totalsError: string;
  activity?: DailyReportActivity;
  onRetry: () => void;
  onRecordingSaved?: () => void;
  hasRegisters?: boolean;
  registerActivity?: ReturnType<typeof useDashboardRegisterActivity>;
}) {
  const { db, mode, selection, cloudDomains, refreshCloudDomain, trackingViewMetricIds, trackingMetricIds, canViewSummaries, readOnly } = useStore();
  const [recording, setRecording] = useState<{ metric: DailyRecordingMetric; projectId: string; date: string } | null>(null);
  const recordingScroll = useRef<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (recording || !recordingScroll.current) return;
    const position = recordingScroll.current;
    recordingScroll.current = null;
    // The dialog releases its focus and scroll locks as it unmounts.
    const frame = requestAnimationFrame(() => window.scrollTo({ ...position, behavior: "instant" }));
    return () => cancelAnimationFrame(frame);
  }, [recording]);
  const showRegisterActivity = Boolean(registerActivity);
  const { now: todayInIndia, ready, minimumDate } = useReportingPeriod();
  const dashboardHeading = date === todayInIndia ? "Today on site" : "On site";
  const viewMetricIds = trackingViewMetricIds ?? trackingMetricIds;
  const canViewDailyReport = canViewSummaries && ready && !dateInputError(date, minimumDate ?? undefined, todayInIndia) &&
    siteReportOptions(db, projectId, viewMetricIds, canViewSummaries).some(option => option.id === "daily");
  const entryWindow = useEntryWindow(undefined, totalsReady && !readOnly);
  const report = useMemo(() => activity ?? dailyReportActivity(db, projectId, date, viewMetricIds),
    [activity, db, projectId, date, viewMetricIds]);
  const show = (id: string) => totalsReady && (visibleTotalIds?.has(id) ?? true);
  const showPresent = report.canViewAttendance && show("workforce:present");
  const showAbsent = report.canViewAttendance && show("workforce:absent");
  const showAttendance = showPresent || showAbsent;
  const showLabour = report.canViewLabour && show("workforce:labour");
  const showWork = !showRegisterActivity && totalsReady && report.canViewWork && (!visibleTotalIds || [...visibleTotalIds].some(id => id.startsWith("work-item:")));
  const showDiary = report.canViewDiary && show("daily:daily-work-notes");
  const showMachinery = report.canViewMachinery && show("machinery-usage:daily");
  const domainStatus = (domain: CloudDomain) => {
    if (activity || mode !== "supabase") return "ready";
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
  const workLines = (report.diary?.works ?? "").split("\n").map(line => line.trim()).filter(Boolean);
  const WorkLines = showRegisterActivity ? "ul" : "ol";
  const machineryLabel = defaultMetricLabel(db, projectId, "daily-machinery-usage");
  const machineryEntryStatus = domainStatus("customTracking");
  const hasRecordAccess = (id: string) => !readOnly &&
    (trackingMetricIds === null || trackingMetricIds.includes(id));
  const canRecord = (id: string) => hasRecordAccess(id) && !entryWindow.isDateLocked(date);
  const hasWritableSection = (showAttendance && hasRecordAccess("attendance")) ||
    (showLabour && hasRecordAccess("labour")) || (showMachinery && hasRecordAccess("daily-machinery-usage")) ||
    (showDiary && hasRecordAccess("daily-work-notes"));
  const hasSavedActivity = report.attendance !== null || report.labour !== null ||
    report.hasMachinerySheet || report.diary !== null;
  const showFutureDate = registerActivity && !registerActivity.loading && !registerActivity.failed &&
    registerActivity.rows.length === 0 && workforceStatus === "ready" && !hasSavedActivity &&
    hasWritableSection && entryWindow.now !== null && date > entryWindow.today && entryWindow.isDateLocked(date);
  const showFutureDateLabel = showRegisterActivity && totalsReady && date > todayInIndia && !showFutureDate;
  const workforceNote = [
    showAttendance && !report.attendance ? "Attendance not marked." : "",
    showLabour && report.labour === null ? "No labour count recorded." : "",
  ].filter(Boolean).join(" ");
  const createHref = (path: string) => dailyRecordHref(path, projectId, date, { record: "new" });
  const recordButton = (metric: DailyRecordingMetric, label: string) =>
    <button type="button" className={showRegisterActivity ? "summary-compact-action" : "daily-report-text-link"} aria-haspopup="dialog"
      onClick={event => {
        recordingScroll.current = { left: window.scrollX, top: window.scrollY };
        event.currentTarget.focus({ preventScroll: true });
        setRecording({ metric, projectId, date });
      }}>{label}</button>;
  const attendanceHref = (status?: "Present" | "Absent") => dailyRecordHref("/attendance", projectId, date,
    status ? { viewDate: date, attendanceStatus: status } : { viewDate: date });
  const labourHref = dailyRecordHref("/labour", projectId, date, { viewDate: date });
  const workforceRow = (label: string, count: number | undefined, href: string, missing: string, linkSaved = showRegisterActivity) => {
    const value = count === undefined ? "—" : number(count);
    const missingLabel = count === undefined ? missing : undefined;
    const total = showRegisterActivity
      ? <SummaryMeasure value={missingLabel ? <span aria-label={missingLabel}>{value}</span> : value} />
      : <strong aria-label={missingLabel}>{value}</strong>;
    if (linkSaved && count !== undefined) {
      const chevron = <ChevronRight size={14} aria-hidden="true" />;
      return <Link className="daily-report-workforce-row daily-report-workforce-link" href={href} aria-label={`${label}: ${value}`}>
        <span>{label}</span>
        {showRegisterActivity ? <>{total}{chevron}</> : <span className="daily-report-workforce-value">{total}{chevron}</span>}
      </Link>;
    }
    return <div className="daily-report-workforce-row"><span>{label}</span>{total}</div>;
  };
  const machineryAction = report.hasMachinerySheet ?
    <Link className="daily-report-text-link" href={dailyRecordHref("/daily-machinery-usage", projectId, date, { viewDate: date })}>
      View usage sheet <ChevronRight size={14} aria-hidden="true" /></Link>
    : canRecord("daily-machinery-usage") && recordButton("daily-machinery-usage", "Record usage");
  const workWritable = visibleWorkItems(db, projectId, viewMetricIds).some(item => canRecord(item.id));

  const attendanceAction = showAttendance && workforceStatus === "ready" && (report.attendance
    ? <Link className="daily-report-text-link" href={attendanceHref()}>
      View attendance <ChevronRight size={14} aria-hidden="true" /></Link>
    : canRecord("attendance") && recordButton("attendance", "Mark attendance"));
  const labourAction = showLabour && workforceStatus === "ready" && (report.labour !== null
    ? <Link className="daily-report-text-link" href={labourHref}>
      View labour count <ChevronRight size={14} aria-hidden="true" /></Link>
    : canRecord("labour") && recordButton("labour", "Record labour count"));
  const diaryAction = workStatus === "ready" && (report.diary
    ? <Link className="daily-report-text-link" href={dailyRecordHref("/daily-work-notes", projectId, date, { entry: report.diary.id })}>
      View diary entry <ChevronRight size={14} aria-hidden="true" /></Link>
    : canRecord("daily-work-notes") && recordButton("daily-work-notes", "Add diary note"));
  const diarySection = showDiary && <section className="daily-report-section" aria-labelledby="daily-report-diary">
    <div className={showRegisterActivity ? "daily-report-section-heading" : undefined}>
      <h2 id="daily-report-diary" className="summary-register-heading">
        {showRegisterActivity && <NotebookPen aria-hidden="true" />}Work Diary
      </h2>
      {showRegisterActivity && diaryAction}
    </div>
    {workStatus !== "ready" ? domainMessage("customTracking", workStatus, "Work Diary") : report.diary ? <>
      {workLines.length === 1 && workLines[0].length <= 120 ? <p className="daily-report-diary-note">{workLines[0]}</p>
        : workLines.length > 0 ? <WorkLines className="work-note-lines">{workLines.map((line, index) => <li key={index}>{line}</li>)}</WorkLines>
          : <p className="hint">No work notes recorded.</p>}
      {report.diary.remarks && <div className="daily-report-remarks"><strong>General remarks</strong><p>{report.diary.remarks}</p></div>}
      {report.diary.photos.length > 0 && <div className="daily-report-photos"><strong>Photos of work done</strong>
        {showRegisterActivity && <span className="daily-report-count">{report.diary.photos.length}</span>}
        <DiaryPhotoGallery key={report.diary.id} photos={report.diary.photos} compact={showRegisterActivity} /></div>}
      {!showRegisterActivity && !visibleTotalIds && diaryAction}
    </> : <div className="daily-report-empty"><p className="hint">No diary entry for this day.</p>
      {!showRegisterActivity && diaryAction}</div>}
  </section>;

  const workforceSection = (showAttendance || showLabour) && <section className="daily-report-section" aria-labelledby="daily-report-workforce">
    <div className="daily-report-section-heading">
      <h2 id="daily-report-workforce" className="summary-register-heading">
        {showRegisterActivity ? <><Users aria-hidden="true" />Workforce attendance</> : "Workforce"}
      </h2>
      {(attendanceAction || labourAction) &&
        <div className="daily-report-workforce-actions">{attendanceAction}{labourAction}</div>}
    </div>
    {workforceStatus === "ready" && <div className="daily-report-workforce-grid">
      {showPresent && workforceRow("Employees present", report.attendance?.present, attendanceHref("Present"), "No attendance recorded")}
      {showAbsent && workforceRow("Employees absent", report.attendance?.absent, attendanceHref("Absent"), "No attendance recorded")}
      {showLabour && workforceRow("Labourers", report.labour ?? undefined, labourHref, "No labour count recorded", true)}
    </div>}
    {workforceStatus !== "ready" ? domainMessage("workforce", workforceStatus, "Workforce") : <>
      {showRegisterActivity && workforceNote && <p className="hint daily-report-workforce-note">{workforceNote}</p>}
      {!visibleTotalIds && showLabour && !showAttendance &&
        <Link className="daily-report-text-link" href={dailyRecordHref("/labour", projectId, date)}>View labour records <ChevronRight size={14} aria-hidden="true" /></Link>}
    </>}
  </section>;
  const machineCount = new Set(report.machinery.map(row => row.machineId)).size;
  const machinerySection = showMachinery && <section className="daily-report-section daily-report-compact-section" aria-labelledby="daily-report-machinery">
    <div className={showRegisterActivity ? "daily-report-section-heading" : undefined}>
      <h2 id="daily-report-machinery" className="summary-register-heading">
        {showRegisterActivity && <Truck aria-hidden="true" />}{machineryLabel}
        {showRegisterActivity && machineryEntryStatus === "ready" && report.hasMachinerySheet &&
          <span className="daily-report-count" aria-label={`${machineCount} ${machineCount === 1 ? "machine" : "machines"} used`}>{machineCount}</span>}
      </h2>
      {showRegisterActivity && machineryEntryStatus === "ready" && machineryAction}
    </div>
    {machineryEntryStatus !== "ready" ? domainMessage("customTracking", machineryEntryStatus, machineryLabel)
      : !report.hasMachinerySheet ? <div className="daily-report-empty"><p className="hint">No machinery usage recorded for this day.</p>
        {!showRegisterActivity && machineryAction}</div> : <>
        {report.machinery.length === 0 && <p className="hint">0 machines marked used.</p>}
        {report.machinery.length > 0 && <DashboardMachineTable rows={report.machinery.map(row => ({
          id: row.id,
          name: row.name,
          type: row.type,
          usage: [{ quantity: number(row.quantity, 6), unit: row.unit }],
          href: dailyRecordHref("/daily-machinery-usage", projectId, date, { machineId: row.machineId }),
        }))} />}
        {!showRegisterActivity && machineryAction}
      </>}
  </section>;

  return <section className={`group-summary-card dashboard-daily-report${showRegisterActivity ? " dashboard-daily-report--overview" : ""}`} aria-labelledby="today-on-site-title">
    <header className="register-header daily-report-header">
      <PageHeading title={showRegisterActivity ? dashboardHeading : "On site"} headingId="today-on-site-title" hideIcon
        titleLabel={canViewDailyReport && <Link className="daily-report-text-link" href={dailyReportPreviewHref(projectId, date)}>
          View daily report <ChevronRight size={14} aria-hidden="true" />
        </Link>}
        action={<div className="daily-report-actions">
        {registerActivity && <DashboardRegisterActivity projectId={projectId} date={date} activity={registerActivity} />}
        <div className="daily-report-date-controls" role="group" aria-label="Daily report date">
        <div className="daily-report-date-navigation">
        <button type="button" className="btn btn-secondary" aria-label="Previous day" onClick={() => onDateChange(shiftDay(date, -1))}><ChevronLeft size={17} /></button>
        <label className="daily-report-date-picker">
          <CalendarDays size={16} aria-hidden="true" />
          <span className="daily-report-date-copy">
            <span className="daily-report-date-value">{displayDate(date)}</span>
            {showFutureDateLabel && <span id="daily-report-date-notice" className="daily-report-date-notice">Future date</span>}
          </span>
          <input type="date" aria-label="Choose report date" aria-describedby={showFutureDateLabel ? "daily-report-date-notice" : undefined}
            value={date} onChange={event => { if (event.target.value) onDateChange(event.target.value); }} />
        </label>
        <button type="button" className="btn btn-secondary" aria-label="Next day" onClick={() => onDateChange(shiftDay(date, 1))}><ChevronRight size={17} /></button>
        </div>
        <button type="button" className={`btn ${showRegisterActivity ? "btn-primary" : "btn-secondary"} daily-report-today`} onClick={() => onDateChange(businessDay())}>Today</button>
        </div>
      </div>} />
    </header>

    {!totalsReady ? <div className="daily-report-section"><p className="hint" role={totalsError ? "alert" : "status"}>
          {totalsError || "Loading On site…"}</p>
      {totalsError && <Button type="button" variant="secondary" onClick={onRetry}>Retry</Button>}
    </div> : showFutureDate ? <section className="daily-report-section daily-report-future" aria-labelledby="daily-report-future">
      <IconTile><CalendarDays size={16} /></IconTile>
      <div>
        <h2 id="daily-report-future">Future date</h2>
        <p className="hint">You can start recording activity on the selected date.</p>
      </div>
    </section> : <>
    {showRegisterActivity ? <>
      {workforceSection}
      {(showMachinery || showDiary) && <div className="daily-report-main daily-report-details">{machinerySection}{diarySection}</div>}
    </> : <>
    {(showAttendance || showLabour || showWork || showMachinery) && <div className="daily-report-main">
    {workforceSection}
    {(showMachinery || showWork) && <div className="daily-report-middle">
    {showWork && (workStatus !== "ready" ? <section className="daily-report-section">{domainMessage("customTracking", workStatus, "Work executed")}</section> :
      <section className="daily-report-section daily-report-compact-section" aria-labelledby="daily-report-work">
        <h2 id="daily-report-work" className="summary-register-heading">{date === businessDay() ? "Work executed today" : `Work executed on ${displayDate(date)}`}</h2>
        {workRows.length ? <ul className="dashboard-compact-list dashboard-daily-work-list">{workRows.map(row => <li key={row.key}>
          <Link href={datedWorkItemHref(row.href, projectId, date)}>{row.label}</Link>
          <strong>{number(row.quantity)}</strong><span className="dashboard-quantity-unit">{row.unit}</span>
        </li>)}</ul>
          : <div className="daily-report-empty"><p className="hint">No work quantities recorded for this day.</p>
            {workWritable && <Link className="daily-report-text-link" href={createHref("/work-log")}>Record work</Link>}</div>}
      </section>)}
    {machinerySection}
    </div>}
    </div>}
    {diarySection}
    </>}
    {!showAttendance && !showLabour && !showMachinery && !showWork && !showDiary &&
      <div className="daily-report-section"><p className="hint">{!hasRegisters ? "No tracking access assigned" :
        !visibleTotalIds || (!report.canViewAttendance && !report.canViewLabour && !report.canViewWork && !report.canViewDiary && !report.canViewMachinery)
          ? "No report sections are available for this site." : "No daily report items selected."}</p></div>}
    </>}
    {recording?.projectId === projectId && <DailyReportRecording {...recording} standalone={!showRegisterActivity}
      onClose={() => setRecording(null)} onSaved={() => {
        setRecording(null);
        onRecordingSaved?.();
      }} />}
  </section>;
}
