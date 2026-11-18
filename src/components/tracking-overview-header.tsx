"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal, Plus, Settings2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { siteTrackingWorkspace, workspaceTrackingGroups } from "@/lib/tracking-workspace";
import { MetricForm } from "./custom-tracking";
import { OverviewHeader } from "./overview-header";
import { useStore } from "./store";
import { AddWorkItem } from "./work-sheet";
import { AddMaterialButton } from "./add-material";

export function TrackingOverviewHeader({
  projectId, groupId, title, description,
}: { projectId: string; groupId: string; title: string; description: string }) {
  const { db, role, readOnly } = useStore();
  const [addingMetric, setAddingMetric] = useState(false);
  const [addingWorkItem, setAddingWorkItem] = useState(false);
  const canManage = role === "Super Admin" && !readOnly && workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).some((group) => group.id === groupId && !group.hidden);
  const isWorkLog = groupId === "Daily Work";
  const isMaterials = groupId === "Materials";
  return <>
    <OverviewHeader title={title} description={description} className={isMaterials ? "materials-overview-heading" : ""} action={canManage && <>
      {isMaterials && <AddMaterialButton projectId={projectId} />}
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger className="tracking-overview-menu-trigger" aria-label={`Actions for ${title} group`}>
          <MoreHorizontal size={17} aria-hidden="true" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="compact-record-menu" align="end" sideOffset={5} collisionPadding={8} aria-label={`${title} group actions`}>
            {isWorkLog && <DropdownMenu.Item onSelect={() => setAddingWorkItem(true)}><Plus size={15} aria-hidden="true" />Add work item</DropdownMenu.Item>}
            <DropdownMenu.Item onSelect={() => setAddingMetric(true)}><Plus size={15} aria-hidden="true" />{isWorkLog ? "Add custom metric" : "Add metric"}</DropdownMenu.Item>
            <DropdownMenu.Item asChild><Link href={`/custom-tracking?group=${encodeURIComponent(groupId)}`}><Settings2 size={15} aria-hidden="true" />Manage group</Link></DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </>} />
    {addingMetric && <MetricForm projectId={projectId} initialGroup={groupId} onClose={() => setAddingMetric(false)} />}
    {addingWorkItem && <AddWorkItem projectId={projectId} onClose={() => setAddingWorkItem(false)} />}
  </>;
}
