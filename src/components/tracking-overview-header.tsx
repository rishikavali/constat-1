"use client";

import { siteTrackingWorkspace, workspaceTrackingGroups } from "@/lib/tracking-workspace";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { useStore } from "./store";
import { AddMaterialButton } from "./add-material";
import { DashboardStandingDateRange } from "./reporting-period";

export function TrackingOverviewHeader({
  projectId, groupId, title, description, search,
}: { projectId: string; groupId: string; title: string; description: string; search?: React.ReactNode }) {
  const { db, role, readOnly } = useStore();
  const canManage = role === "Super Admin" && !readOnly && workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).some((group) => group.id === groupId && !group.hidden);
  const isMaterials = groupId === "Materials";
  const compactPeriod = groupId === "Machinery" || groupId === "Attendance";
  return <>
    <RegisterHeader title={title} description={description} summary
      dateControl={compactPeriod ? <DashboardStandingDateRange label={groupId === "Machinery" ? "Machinery" : "Workforce"} /> : undefined} />
    <RegisterToolbar search={search} action={canManage && isMaterials && <AddMaterialButton projectId={projectId} />} />
  </>;
}
