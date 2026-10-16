"use client";

import Link from "next/link";
import { visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { useStore } from "./store";
import { Empty, PageHeading } from "./ui";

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
      {group.items.length ? (
        <div className="tracking-workspace-groups">
          {group.items.map((item) => (
            <section key={item.id} className="tracking-workspace-group">
              <h3>
                <Link href={item.href}>{item.label}</Link>
              </h3>
              <p className="hint">Entries and history for this metric.</p>
              <Link className="btn btn-secondary" href={item.href}>
                View records
              </Link>
            </section>
          ))}
        </div>
      ) : (
        <Empty
          title="No metrics in this group"
          description="Use Manage Metrics to add or restore metrics for this site."
        />
      )}
    </>
  );
}
