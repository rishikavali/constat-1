"use client";
import { useEffect, useState } from "react";
import { isCalendarDay, kolkataDay } from "@/lib/dashboard-date-range";

export function useSiteDateBoundary(projectId: string, mode: string) {
  const [result, setResult] = useState<{
    projectId: string;
    minimumDate: string | null;
    error: string | null;
  } | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (mode !== "supabase") return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(
          `/api/sites/${encodeURIComponent(projectId)}/date-boundary`,
          { cache: "no-store", signal: controller.signal },
        );
        const data = await response.json();
        if (
          !response.ok ||
          data.projectId !== projectId ||
          (data.minimumDate !== null &&
            (!isCalendarDay(data.minimumDate) ||
              data.minimumDate > kolkataDay()))
        )
          throw new Error(data.error || "Site dates could not be loaded.");
        if (!controller.signal.aborted)
          setResult({ projectId, minimumDate: data.minimumDate, error: null });
      } catch (error) {
        if (!controller.signal.aborted)
          setResult({
            projectId,
            minimumDate: null,
            error:
              error instanceof Error
                ? error.message
                : "Site dates could not be loaded.",
          });
      }
    })();
    return () => controller.abort();
  }, [mode, projectId, reload]);
  return {
    minimumDate:
      mode === "supabase" && result?.projectId === projectId
        ? result.minimumDate
        : null,
    loading: mode === "supabase" && result?.projectId !== projectId,
    error:
      mode === "supabase" && result?.projectId === projectId
        ? result.error
        : null,
    retry: () => setReload((value) => value + 1),
  };
}
