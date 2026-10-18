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
import { EmptyIllustration } from "./empty-illustration";
import { TrackingGroupOverview } from "./tracking-group-overview";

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
      <TrackingGroupOverview
        projectId={projectId}
        items={activities}
        empty={
          <section className="panel empty">
            <EmptyIllustration kind="work" />
            <h3>No work activities yet</h3>
            <p>
              {canManage
                ? "Add a work activity and choose the fields your site team needs to record."
                : "Your Super Admin can add work activities and assign tracking access. Existing history remains available below."}
            </p>
            {canManage && <Button onClick={() => setAdding(true)}><Plus size={16} /> Add work activity</Button>}
          </section>
        }
      />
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
