"use client";

import { visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { useStore } from "./store";
import { Empty } from "./ui";
import { TrackingOverviewHeader } from "./tracking-overview-header";
import { TrackingGroupOverview } from "./tracking-group-overview";
import { ReportingPeriodGate } from "./reporting-period";

const defaultDescriptions: Record<string, string> = {
  Machinery: "Review machinery, diesel and daily usage for your site.",
  Attendance: "Review people, attendance and labour records for your site.",
  Materials: "Review material movement for your site.",
  Accounts: "Review recorded expenses for your site.",
  "Site Operations": "Review stores and site issues for your site.",
};

export function TrackingGroupPage({
  projectId,
  groupId,
}: {
  projectId: string;
  groupId: string;
}) {
  const { db, role, trackingViewMetricIds, trackingMetricIds } = useStore();
  const isAdmin = role === "Super Admin";
  const group = visibleTrackingGroups(
    db,
    projectId,
    trackingViewMetricIds ?? trackingMetricIds,
    isAdmin,
  ).find((item) => item.id === groupId);

  if (!group)
    return (
      <Empty
        title="Tracking group unavailable"
        description="Choose an available tracking group from this site's sidebar."
      />
    );

  return (
    <>
      <TrackingOverviewHeader
        projectId={projectId}
        groupId={group.id}
        title={group.name}
        description={
          group.description ||
          defaultDescriptions[group.id] ||
          "Review this group's records for your site."
        }
      />
      <ReportingPeriodGate>
        <TrackingGroupOverview
          projectId={projectId}
          groupId={group.id}
          items={group.items}
          empty={
            <Empty
              illustration={group.id === "Daily Work" ? "work" : "records"}
              title={group.items.length ? "No activity summaries yet" : "No active metrics in this group"}
              description={group.items.length
                ? "Open a register from the sidebar to manage site items."
                : "No metrics or activities are active in this group yet."}
            />
          }
        />
      </ReportingPeriodGate>
    </>
  );
}
