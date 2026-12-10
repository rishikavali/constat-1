"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { dashboardReportHref, reportLinkedDate } from "@/lib/daily-report-navigation";

export function useReportEntryLink(projectId: string) {
  const params = useSearchParams();
  const router = useRouter();
  const date = params.get("record") === "new" ? reportLinkedDate(params, projectId) : null;
  return {
    date,
    returnToDashboard: date && params.get("reportReturn") === "dashboard"
      ? () => router.replace(dashboardReportHref(projectId, date)) : undefined,
    dismiss: () => {
      if (!date) return;
      const url = new URL(window.location.href);
      url.searchParams.delete("record");
      url.searchParams.delete("reportReturn");
      window.history.replaceState(null, "", url);
    },
  };
}
