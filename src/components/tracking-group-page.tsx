"use client";

import { useState } from "react";
import { hasActivitySummary, visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { siteMaterials } from "@/lib/custom-material";
import { isLegacyMaterial } from "@/lib/tracking-workspace";
import { useStore } from "./store";
import { Empty, SearchInput } from "./ui";
import { TrackingOverviewHeader } from "./tracking-overview-header";
import { TrackingGroupOverview } from "./tracking-group-overview";
import { MachineryGroupOverview } from "./machinery-group-overview";
import { WorkforceGroupOverview } from "./workforce-group-overview";
import { StoresGroupSummary } from "./stores-group-summary";
import { SiteIssuesGroupSummary } from "./site-issues-group-summary";
import { ReportingPeriodGate } from "./reporting-period";

const defaultDescriptions: Record<string, string> = {
  Machinery: "Usage and diesel summary.",
  Attendance: "Attendance and labour summary.",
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
  const [materialSearch, setMaterialSearch] = useState("");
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

  const stores = group.id === "Site Operations" && (trackingViewMetricIds ?? trackingMetricIds)?.includes("stores") !== false
    ? group.items.find(item => item.id === "stores") : undefined;
  const issues = group.id === "Site Operations" ? group.items.find(item => item.id === "issues") : undefined;
  const otherWorkforceItems = group.id === "Attendance"
    ? group.items.filter(item => !["employees", "non-technical-employees", "attendance", "labour"].includes(item.id))
    : [];
  const materials = group.id === "Materials" ? siteMaterials(db, projectId, trackingViewMetricIds ?? trackingMetricIds) : undefined;
  const groupItems = materials ? [
    ...materials.map(material => material.item),
    ...group.items.filter(item => !isLegacyMaterial(item.id) && !materials.some(material => material.item.id === item.id)),
  ] : group.items;
  const query = materials ? materialSearch.trim().toLowerCase() : "";
  const visibleItems = query ? groupItems.filter(item => item.label.toLowerCase().includes(query)) : groupItems;
  return (
    <div className="group-summary-page">
      <TrackingOverviewHeader
        projectId={projectId}
        groupId={group.id}
        title={group.name}
        search={materials && <SearchInput type="search" value={materialSearch} onChange={setMaterialSearch}
          placeholder="Search materials" ariaLabel="Search materials" />}
        description={
          (["Machinery", "Attendance"].includes(group.id) ? defaultDescriptions[group.id] : group.description) ||
          defaultDescriptions[group.id] ||
          "Review this group's records for your site."
        }
      />
      <div className="group-summary-sections">
        {group.id === "Attendance" && <WorkforceGroupOverview projectId={projectId} items={group.items} />}
        {(group.id !== "Attendance" || otherWorkforceItems.length > 0) && <ReportingPeriodGate>
        {group.id === "Machinery" ? <>
          <MachineryGroupOverview projectId={projectId} items={group.items} />
          {group.items.some(item => !["machinery", "diesel", "daily-machinery-usage"].includes(item.id) && hasActivitySummary(db, projectId, item.id)) &&
            <TrackingGroupOverview projectId={projectId} groupId={group.id}
              items={group.items.filter(item => !["machinery", "diesel", "daily-machinery-usage"].includes(item.id) && hasActivitySummary(db, projectId, item.id))}
              empty={null} />}
        </> : group.id === "Attendance" ? <TrackingGroupOverview projectId={projectId} groupId={group.id}
          items={otherWorkforceItems} empty={null} /> : stores || issues ? <>
          {stores && <StoresGroupSummary projectId={projectId} label={stores.label} />}
          {issues && <SiteIssuesGroupSummary projectId={projectId} item={issues} />}
          <TrackingGroupOverview projectId={projectId} groupId={group.id}
            items={group.items.filter(item => item !== stores && item !== issues)} empty={null} />
        </> : <TrackingGroupOverview
          projectId={projectId}
          groupId={group.id}
          items={visibleItems}
          empty={query ? <p className="hint" role="status">No materials match your search</p> :
            <Empty
              illustration={group.id === "Daily Work" ? "work" : "records"}
              title={materials ? "No materials configured" : group.items.length ? "No activity summaries yet" : "No active metrics in this group"}
              description={materials ? "Materials added for this site will appear here." : group.items.length
                ? "Open a register from the sidebar to manage site items."
                : "No metrics or activities are active in this group yet."}
            />
          }
        />}
        </ReportingPeriodGate>}
      </div>
    </div>
  );
}
