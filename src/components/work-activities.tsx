"use client";

import Link from "next/link";
import {
  siteTrackingWorkspace,
  workspaceTrackingGroups,
} from "@/lib/tracking-workspace";
import { visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { useStore } from "./store";
import { TrackingOverviewHeader } from "./tracking-overview-header";
import { EmptyIllustration } from "./empty-illustration";
import { TrackingGroupOverview } from "./tracking-group-overview";

export function WorkActivitiesPage({
  projectId,
}: {
  projectId: string;
}) {
  const { db, role, readOnly, trackingViewMetricIds, trackingMetricIds } = useStore();
  const group = workspaceTrackingGroups(
    siteTrackingWorkspace(db, projectId),
  ).find((g) => g.id === "Daily Work")!;
  const canManage = role === "Super Admin" && !readOnly && !group.hidden;
  const activities = visibleTrackingGroups(
    db, projectId, trackingViewMetricIds ?? trackingMetricIds, true,
  ).find((item) => item.id === group.id)?.items.filter((item) => item.id !== "work") ?? [];
  return (
    <>
      <TrackingOverviewHeader
        projectId={projectId}
        groupId={group.id}
        title={group.name}
        description={
          group.description ||
          "Review recorded work for your site."
        }
      />
      <TrackingGroupOverview
        projectId={projectId}
        groupId={group.id}
        items={activities}
        empty={
          <section className="panel empty">
            <EmptyIllustration kind="work" />
            <h3>No tracking metrics yet</h3>
            <p>
              {canManage
                ? "Add a tracking metric and choose the fields your site team needs to record."
                : "Your Super Admin can add tracking metrics and assign access. Existing history remains available below."}
            </p>
          </section>
        }
      />
      {(trackingViewMetricIds ?? trackingMetricIds) === null || (trackingViewMetricIds ?? trackingMetricIds)?.includes("work") ? <>
        <div className="metric-record-toolbar">
          <Link href="/work">Earlier Daily Work records</Link>
        </div>
        <p className="hint">
          Earlier records keep their original activities, fields and history.
          Work output metrics are separate from material stock tracking.
        </p>
      </> : null}
    </>
  );
}
