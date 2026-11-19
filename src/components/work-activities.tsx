"use client";

import {
  siteTrackingWorkspace,
  workspaceTrackingGroups,
} from "@/lib/tracking-workspace";
import { visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { useStore } from "./store";
import { TrackingOverviewHeader } from "./tracking-overview-header";
import { EmptyIllustration } from "./empty-illustration";
import { useReportingPeriod } from "./reporting-period";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { withReportingPeriod } from "@/lib/reporting-period";
import { displayDate, inRange } from "@/lib/format";
import { WorkValueTable } from "./work-value-table";
import { SummaryRecordLink, SummaryRegisterHeading } from "./summary-register-link";

export function WorkActivitiesPage({
  projectId,
}: {
  projectId: string;
}) {
  const { db, role, readOnly, canViewWorkValues, trackingViewMetricIds, trackingMetricIds } = useStore();
  const { from, to, period } = useReportingPeriod();
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const group = workspaceTrackingGroups(
    siteTrackingWorkspace(db, projectId),
  ).find((g) => g.id === "Daily Work")!;
  const activities = visibleTrackingGroups(
    db, projectId, viewIds, role === "Super Admin",
  ).find((item) => item.id === group.id)?.items.filter((item) =>
    item.id === "work-log" || item.id === "daily-work-notes") ?? [];
  const sheet = activities.find(item => item.id === "work-log");
  const items = visibleWorkItems(db, projectId, viewIds).map(item => ({
    ...item, href: withReportingPeriod(`/work-log?item=${encodeURIComponent(item.definition.id)}`, period),
  }));
  const diary = activities.find(item => item.id === "daily-work-notes");
  const notes = diary ? db.defaultTrackingEntries.filter(row => row.projectId === projectId &&
    row.metricId === diary.id && inRange(row.date, from, to))
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)) : [];
  const recordedDays = new Set(notes.map(row => row.date)).size;
  return (
    <div className="group-overview">
      <TrackingOverviewHeader
        projectId={projectId}
        groupId={group.id}
        title={group.name}
        description={
          group.description ||
          "Review recorded work for your site."
        }
      />
      {activities.length ? <div className="work-log-summary">
        {sheet && <section className="work-log-summary-card" aria-labelledby="work-log-sheet-heading">
          <SummaryRegisterHeading id="work-log-sheet-heading" label={sheet.label} href={withReportingPeriod(sheet.href, period)} chevron />
          {items.length > 0 ? <WorkValueTable items={items} entries={db.customTrackingEntries} from={from} to={to}
            rateEvents={db.workItemRateEvents} canViewValues={canViewWorkValues} canEditRates={!readOnly && role === "Super Admin"} linkRows />
            : <p className="hint">No visible work items for this site.</p>}
        </section>}
        {diary && <section className="work-log-summary-card" aria-labelledby="work-log-diary-heading">
          <SummaryRegisterHeading id="work-log-diary-heading" label={diary.label} href={withReportingPeriod(diary.href, period)} chevron />
          <div className="machinery-overview-diesel-totals">
            <div><span>Days recorded</span><strong>{recordedDays}</strong></div>
            <div><span>Latest entry</span><strong>{notes.length ? displayDate(notes[0].date) : "—"}</strong></div>
          </div>
          {notes.length ? <div className="table-scroll"><table className="workspace-table work-log-diary-preview">
            <thead><tr><th scope="col">Date</th><th scope="col">Works executed</th></tr></thead>
            <tbody>{notes.slice(0, 5).map(note => <tr key={note.id}>
              <td data-table-column="date">{displayDate(note.date)}</td>
              <td><SummaryRecordLink href={withReportingPeriod(`${diary.href}?entry=${encodeURIComponent(note.id)}`, period)}>
                <span>{note.values.works?.trim().replaceAll("\n", " · ") || "—"}</span>
              </SummaryRecordLink></td>
            </tr>)}</tbody>
          </table></div> : <p className="hint">No diary entries in this period.</p>}
        </section>}
      </div> : <section className="panel empty"><EmptyIllustration kind="work" />
        <h3>No tracking metrics yet</h3><p>Your Super Admin can assign access to Work Sheet and Work Diary.</p>
      </section>}
    </div>
  );
}
