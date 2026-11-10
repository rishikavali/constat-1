"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { businessDay } from "@/lib/entry-edit-window";
import { dailyReport } from "@/lib/daily-report";
import { displayDate, number, shiftDay } from "@/lib/format";
import type { CloudDomain } from "@/lib/supabase/operations";
import { DiaryPhotoGallery } from "./diary-photo-gallery";
import { useStore } from "./store";
import { Button, PageHeading } from "./ui";

export function DashboardDailyReport({ projectId }: { projectId: string }) {
  const [date, setDate] = useState(businessDay);
  const { db, mode, selection, cloudDomains, refreshCloudDomain, trackingViewMetricIds, trackingMetricIds } = useStore();
  const viewMetricIds = trackingViewMetricIds ?? trackingMetricIds;
  const report = useMemo(() => dailyReport(db, projectId, date, viewMetricIds), [db, projectId, date, viewMetricIds]);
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
  const workRows = report.workItems.flatMap(item => item.totals.map(total => ({
    key: `${item.id}:${total.unit}`, label: item.label, href: item.href, quantity: total.quantity, unit: total.unit,
  })));
  const workLines = (report.diary?.values.works ?? "").split("\n").map(line => line.trim()).filter(Boolean);

  return <div className="dashboard-daily-report">
    <PageHeading title="Daily report" description="Saved site activity for one day."
      action={<div className="daily-report-date-controls" aria-label="Daily report date">
        <button type="button" className="btn btn-secondary" aria-label="Previous day" onClick={() => setDate(day => shiftDay(day, -1))}><ChevronLeft size={17} /></button>
        <label className="daily-report-date-picker"><CalendarDays size={16} aria-hidden="true" /><span className="visually-hidden">Report date</span>
          <input type="date" aria-label="Report date" value={date} onChange={event => { if (event.target.value) setDate(event.target.value); }} /></label>
        <button type="button" className="btn btn-secondary" aria-label="Next day" onClick={() => setDate(day => shiftDay(day, 1))}><ChevronRight size={17} /></button>
      </div>} />
    <p className="daily-report-day">{displayDate(date)}</p>

    {workforceStatus !== "ready" ? domainMessage("workforce", workforceStatus, "Workforce") :
      (report.canViewAttendance || report.canViewLabour) && <section className="panel daily-report-section" aria-labelledby="daily-report-workforce">
        <h2 id="daily-report-workforce">Workforce</h2>
        <div className="daily-report-workforce-grid">
          {report.canViewAttendance && <div><span>Employees present</span><strong>{report.attendance ? number(report.attendance.present) : "—"}</strong>
            <small>{report.attendance ? "Saved attendance" : "No attendance recorded"}</small></div>}
          {report.canViewAttendance && <div><span>Employees absent</span><strong>{report.attendance ? number(report.attendance.absent) : "—"}</strong>
            <small>{report.attendance ? "Saved attendance" : "No attendance recorded"}</small></div>}
          {report.canViewLabour && <div><span>Labour count</span><strong>{report.labour === null ? "—" : number(report.labour)}</strong>
            <small>{report.labour === null ? "No labour count recorded" : "Saved labour count"}</small></div>}
        </div>
        {report.attendance && <Link className="daily-report-text-link" href={`/attendance?viewDate=${date}`}>View attendance →</Link>}
      </section>}

    {workStatus !== "ready" ? domainMessage("customTracking", workStatus, "Work and diary") : <>
      {report.canViewWork && <section className="panel daily-report-section" aria-labelledby="daily-report-work">
        <h2 id="daily-report-work">Work executed</h2>
        {workRows.length ? <div className="daily-report-table-scroll"><table className="daily-report-work-table"><thead><tr>
          <th scope="col">Description of work</th><th scope="col">Quantity executed</th>
        </tr></thead><tbody>{workRows.map(row => <tr key={row.key}><td><Link href={row.href}>{row.label}</Link></td>
          <td>{number(row.quantity)}{row.unit ? ` ${row.unit}` : ""}</td></tr>)}</tbody></table></div>
          : <p className="hint">No work quantities recorded for this day.</p>}
      </section>}
      {report.canViewDiary && <section className="panel daily-report-section" aria-labelledby="daily-report-diary">
        <h2 id="daily-report-diary">Work Diary</h2>
        {report.diary ? <>
          {workLines.length > 0 ? <ol className="work-note-lines">{workLines.map((line, index) => <li key={index}>{line}</li>)}</ol>
            : <p className="hint">No work notes recorded.</p>}
          {report.diary.values.remarks && <div className="daily-report-remarks"><strong>General remarks</strong><p>{report.diary.values.remarks}</p></div>}
          {!!report.diary.diaryPhotos?.length && <div className="daily-report-photos"><strong>Photos of work done</strong>
            <DiaryPhotoGallery photos={report.diary.diaryPhotos} /></div>}
        </> : <p className="hint">No diary entry for this day.</p>}
      </section>}
    </>}
    {workforceStatus === "ready" && workStatus === "ready" && !report.canViewAttendance && !report.canViewLabour && !report.canViewWork && !report.canViewDiary &&
      <div className="panel daily-report-section"><p className="hint">No report sections are available for this site.</p></div>}
  </div>;
}
