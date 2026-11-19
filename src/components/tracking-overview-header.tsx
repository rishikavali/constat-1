"use client";

import { siteTrackingWorkspace, workspaceTrackingGroups } from "@/lib/tracking-workspace";
import { OverviewHeader } from "./overview-header";
import { useStore } from "./store";
import { AddMaterialButton } from "./add-material";
import { DashboardStandingDateRange } from "./reporting-period";

export function TrackingOverviewHeader({
  projectId, groupId, title, description,
}: { projectId: string; groupId: string; title: string; description: string }) {
  const { db, role, readOnly } = useStore();
  const canManage = role === "Super Admin" && !readOnly && workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).some((group) => group.id === groupId && !group.hidden);
  const isMaterials = groupId === "Materials";
  const compactPeriod = groupId === "Machinery" || groupId === "Attendance";
  return <>
    <OverviewHeader title={title} description={description} className={isMaterials ? "materials-overview-heading" : groupId === "Attendance" ? "workforce-overview-page-heading" : ""}
      action={canManage && isMaterials ? <AddMaterialButton projectId={projectId} /> : undefined}
      periodControl={compactPeriod ? <DashboardStandingDateRange label={groupId === "Machinery" ? "Machinery" : "Workforce"} /> : undefined} />
  </>;
}
