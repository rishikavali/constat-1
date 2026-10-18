"use client";

import Link from "next/link";
import { visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { useStore } from "./store";
import { Empty, PageHeading } from "./ui";
import { TrackingGroupOverview } from "./tracking-group-overview";

export function TrackingGroupPage({
  projectId,
  groupId,
}: {
  projectId: string;
  groupId: string;
}) {
  const { db, role, trackingMetricIds } = useStore();
  const isAdmin = role === "Super Admin";
  const group = visibleTrackingGroups(
    db,
    projectId,
    trackingMetricIds,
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
      <PageHeading
        title={group.name}
        description={
          group.description || "Choose a metric to enter or review its records."
        }
        action={
          isAdmin ? (
            <Link className="btn btn-secondary" href="/custom-tracking">
              Manage Metrics
            </Link>
          ) : undefined
        }
      />
      <TrackingGroupOverview
        projectId={projectId}
        items={group.items}
        empty={
          <Empty
            illustration={group.id === "Daily Work" ? "work" : "records"}
            title="No active metrics in this group"
            description="Use Manage Metrics to add or restore metrics for this site."
          />
        }
      />
    </>
  );
}
