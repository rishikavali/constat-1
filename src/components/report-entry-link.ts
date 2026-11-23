"use client";

import { useSearchParams } from "next/navigation";
import { reportLinkedDate } from "@/lib/daily-report-navigation";

export function useReportEntryLink(projectId: string) {
  const params = useSearchParams();
  const date = params.get("record") === "new" ? reportLinkedDate(params, projectId) : null;
  return { date, dismiss: () => {
    if (!date) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("record");
    window.history.replaceState(null, "", url);
  } };
}
