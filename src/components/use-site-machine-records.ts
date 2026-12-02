import { useMemo } from "react";
import { siteMachineRecords } from "@/lib/machine-register";
import { useStore } from "./store";

export function useSiteMachineRecords(projectId?: string) {
  const { db, trackingMetricIds, trackingViewMetricIds } = useStore();
  const { machines, defaultTrackingEntries } = db;
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  return useMemo(() => siteMachineRecords({ machines, defaultTrackingEntries }, projectId, viewIds),
    [machines, defaultTrackingEntries, projectId, viewIds]);
}
