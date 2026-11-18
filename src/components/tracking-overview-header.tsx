"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { siteTrackingWorkspace, workspaceTrackingGroups } from "@/lib/tracking-workspace";
import { OverviewHeader } from "./overview-header";
import { useStore } from "./store";
import { AddWorkItem } from "./work-sheet";
import { AddMaterialButton } from "./add-material";
import { Button } from "./ui";

export function TrackingOverviewHeader({
  projectId, groupId, title, description,
}: { projectId: string; groupId: string; title: string; description: string }) {
  const { db, role, readOnly } = useStore();
  const [addingWorkItem, setAddingWorkItem] = useState(false);
  const canManage = role === "Super Admin" && !readOnly && workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).some((group) => group.id === groupId && !group.hidden);
  const isWorkLog = groupId === "Daily Work";
  const isMaterials = groupId === "Materials";
  return <>
    <OverviewHeader title={title} description={description} className={isMaterials ? "materials-overview-heading" : ""} action={canManage && <>
      {isMaterials && <AddMaterialButton projectId={projectId} />}
      {isWorkLog && <Button onClick={() => setAddingWorkItem(true)}><Plus size={16} aria-hidden="true" />Add work item</Button>}
    </>} />
    {addingWorkItem && <AddWorkItem projectId={projectId} onClose={() => setAddingWorkItem(false)} />}
  </>;
}
