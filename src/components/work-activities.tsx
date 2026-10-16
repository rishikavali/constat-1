"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import {
  siteTrackingWorkspace,
  workspaceTrackingGroups,
  workspaceTrackingItems,
} from "@/lib/tracking-workspace";
import { permittedTrackingItems } from "@/lib/tracking-access";
import { useStore } from "./store";
import { MetricForm } from "./custom-tracking";
import { Button, PageHeading } from "./ui";

export function WorkActivitiesPage({
  projectId,
  add = false,
}: {
  projectId: string;
  add?: boolean;
}) {
  const { db, role, readOnly, trackingMetricIds } = useStore();
  const [adding, setAdding] = useState(add);
  const router = useRouter();
  const group = workspaceTrackingGroups(
    siteTrackingWorkspace(db, projectId),
  ).find((g) => g.id === "Daily Work")!;
  const canManage = role === "Super Admin" && !readOnly && !group.hidden;
  const activities = permittedTrackingItems(
    workspaceTrackingItems(db, projectId),
    trackingMetricIds,
  ).filter((item) => item.group === group.id);
  return (
    <>
      <PageHeading
        title={group.name}
        description={
          group.description ||
          "Choose a work activity to enter or review its dated records."
        }
        action={
          canManage ? (
            <Button onClick={() => setAdding(true)}>
              <Plus size={16} /> Add work activity
            </Button>
          ) : undefined
        }
      />
      {activities.length ? (
        <div className="tracking-workspace-groups">
          {activities.map((activity) => (
            <section key={activity.id} className="tracking-workspace-group">
              <h3>
                <Link href={activity.href}>{activity.label}</Link>
              </h3>
              <p className="hint">Entries and history for this activity.</p>
              <Link className="btn btn-secondary" href={activity.href}>
                View records
              </Link>
            </section>
          ))}
        </div>
      ) : (
        <section className="panel empty">
          <h3>No work activities yet</h3>
          <p>
            {canManage
              ? "Add a work activity and choose the fields your site team needs to record."
              : "Your Super Admin can add work activities and assign tracking access. Existing history remains available below."}
          </p>
        </section>
      )}
      <div className="metric-record-toolbar">
        <Link href="/custom-tracking">Manage Metrics</Link>
        <Link href="/work">Earlier Daily Work records</Link>
      </div>
      <p className="hint">
        Earlier records keep their original activities, fields and history. New
        work activities are separate from material stock tracking.
      </p>
      {canManage && adding && (
        <MetricForm
          projectId={projectId}
          initialGroup="Daily Work"
          onClose={() => {
            setAdding(false);
            if (add) router.replace("/work-activities");
          }}
        />
      )}
    </>
  );
}
