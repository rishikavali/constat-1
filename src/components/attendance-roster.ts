"use client";

import { useEffect, useState } from "react";
import type { TechnicalEmployee } from "@/lib/models";
import { useStore } from "./store";

export type AttendancePerson = Pick<TechnicalEmployee, "id" | "name" | "designation" | "employeeType" | "status">;

export function useAttendanceRoster(projectId: string, enabled: boolean) {
  const { mode, repo, workspace, selection, supabase } = useStore();
  const [attempt, setAttempt] = useState(0);
  const scope = `${workspace.authUser?.id ?? ""}:${selection.companyId}:${projectId}:${attempt}`;
  const [result, setResult] = useState<{ scope: string; people: AttendancePerson[]; error: string } | null>(null);
  useEffect(() => {
    if (!enabled || mode !== "supabase") return;
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("attendance_employee_roster", { target_project_id: projectId });
        if (cancelled) return;
        setResult({
          scope,
          people: (data ?? []).map(row => ({
            id: row.id, name: row.name, designation: row.designation,
            employeeType: row.employee_type === "non_technical" ? "Non-Technical" : "Technical",
            status: row.status === "active" ? "Active" : "Inactive",
          })),
          error: error?.message ?? "",
        });
      } catch (error) {
        if (!cancelled) setResult({ scope, people: [], error: error instanceof Error ? error.message : "Could not load employees." });
      }
    })();
    return () => { cancelled = true; };
  }, [enabled, mode, projectId, scope, supabase]);

  const current = result?.scope === scope ? result : null;
  return {
    people: enabled ? mode === "supabase" ? current?.people ?? [] : repo.attendanceRoster(projectId) : [],
    loading: enabled && mode === "supabase" && !current,
    error: enabled && mode === "supabase" ? current?.error ?? "" : "",
    retry: () => setAttempt(value => value + 1),
  };
}
