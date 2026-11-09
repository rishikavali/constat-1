"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal, Plus, Settings2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { siteTrackingWorkspace, workspaceTrackingGroups } from "@/lib/tracking-workspace";
import { MetricForm } from "./custom-tracking";
import { OverviewHeader } from "./overview-header";
import { useStore } from "./store";

export function TrackingOverviewHeader({
  projectId, groupId, title, description,
}: { projectId: string; groupId: string; title: string; description: string }) {
  const { db, role, readOnly } = useStore();
  const [adding, setAdding] = useState(false);
  const canManage = role === "Super Admin" && !readOnly && workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).some((group) => group.id === groupId && !group.hidden);
  const addLabel = groupId === "Daily Work" ? "Add tracking metric" : "Add metric";
  return <>
    <OverviewHeader title={title} description={description} action={canManage && (
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger className="tracking-overview-menu-trigger" aria-label={`Actions for ${title} group`}>
          <MoreHorizontal size={17} aria-hidden="true" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="compact-record-menu" align="end" sideOffset={5} collisionPadding={8} aria-label={`${title} group actions`}>
            <DropdownMenu.Item onSelect={() => setAdding(true)}><Plus size={15} aria-hidden="true" />{addLabel}</DropdownMenu.Item>
            <DropdownMenu.Item asChild><Link href={`/custom-tracking?group=${encodeURIComponent(groupId)}`}><Settings2 size={15} aria-hidden="true" />Manage group</Link></DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    )} />
    {adding && <MetricForm projectId={projectId} initialGroup={groupId} onClose={() => setAdding(false)} />}
  </>;
}
