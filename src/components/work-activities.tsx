"use client";

import Link from "next/link";
import { useState } from "react";
import {
  siteTrackingWorkspace,
  workspaceTrackingGroups,
} from "@/lib/tracking-workspace";
import { visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { useStore } from "./store";
import { TrackingOverviewHeader } from "./tracking-overview-header";
import { EmptyIllustration } from "./empty-illustration";
import { useReportingPeriod } from "./reporting-period";
import { groupMetricStatistics } from "@/lib/tracking-group-statistics";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { AddWorkItem } from "./work-sheet";
import { Button } from "./ui";

export function WorkActivitiesPage({
  projectId,
}: {
  projectId: string;
}) {
  const { db, role, readOnly, trackingViewMetricIds, trackingMetricIds } = useStore();
  const [adding, setAdding] = useState(false);
  const { from, to } = useReportingPeriod();
  const group = workspaceTrackingGroups(
    siteTrackingWorkspace(db, projectId),
  ).find((g) => g.id === "Daily Work")!;
  const canManage = role === "Super Admin" && !readOnly && !group.hidden;
  const activities = visibleTrackingGroups(
    db, projectId, trackingViewMetricIds ?? trackingMetricIds, true,
  ).find((item) => item.id === group.id)?.items.filter((item) =>
    item.id === "work-log" || item.id === "daily-work-notes") ?? [];
  const itemCount = visibleWorkItems(db, projectId, trackingViewMetricIds ?? trackingMetricIds).length;
  const diary = activities.find(item => item.id === "daily-work-notes");
  const diaryCount = diary ? groupMetricStatistics(db, projectId, diary, from, to,
    trackingViewMetricIds ?? trackingMetricIds).count : 0;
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
      {activities.length ? <div className="tracking-workspace-groups group-summary-grid work-log-overview-cards">
        {activities.some(item => item.id === "work-log") && <section className="tracking-workspace-group group-stat-card">
          <h3>Work Sheet</h3><dl className="group-stat-values group-stat-values--1"><div>
            <dt>Work items</dt><dd>{itemCount}</dd>
          </div></dl>
          <Link className="group-stat-records" href="/work-log">Open Work Sheet <span aria-hidden="true">→</span></Link>
          {canManage && <Button variant="secondary" onClick={() => setAdding(true)}>Add work item</Button>}
        </section>}
        {diary && <section className="tracking-workspace-group group-stat-card">
          <h3>{diary.label}</h3><dl className="group-stat-values group-stat-values--1"><div>
            <dt>Daily notes in this period</dt><dd>{diaryCount}</dd>
          </div></dl>
          <Link className="group-stat-records" href={diary.href}>Open Work Diary <span aria-hidden="true">→</span></Link>
        </section>}
      </div> : <section className="panel empty"><EmptyIllustration kind="work" />
        <h3>No tracking metrics yet</h3><p>Your Super Admin can assign access to Work Sheet and Work Diary.</p>
      </section>}
      {adding && <AddWorkItem projectId={projectId} onClose={() => setAdding(false)} />}
    </div>
  );
}
