"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { dashboardReportHref, reportLinkedDate } from "@/lib/daily-report-navigation";

export function useReportEntryLink(projectId: string) {
  const params = useSearchParams();
  const router = useRouter();
  const date = params.get("record") === "new" ? reportLinkedDate(params, projectId) : null;
  const destination = params.get("reportReturn");
  return {
    date,
    returnToDashboard: date && (destination === "dashboard" || destination === "on-site")
      ? () => router.replace(dashboardReportHref(projectId, date, destination === "on-site" ? "/on-site" : "/dashboard")) : undefined,
    dismiss: () => {
      if (!date) return;
      const url = new URL(window.location.href);
      url.searchParams.delete("record");
      url.searchParams.delete("reportReturn");
      window.history.replaceState(null, "", url);
    },
  };
}
