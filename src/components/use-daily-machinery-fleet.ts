"use client";

import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { machineryUsageMachines, type MachineryUsageMachine } from "@/lib/machinery-usage";
import { useStore } from "./store";

const fleetRowSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1),
  status: z.enum(["Active", "Maintenance", "Inactive"]),
  meter_unit: z.enum(["", "Hours", "Kilometres"]),
});

type FleetState = { key: string; machines: MachineryUsageMachine[]; error: string };

export function useDailyMachineryFleet(projectId: string): {
  machines: MachineryUsageMachine[]; loading: boolean; error: string; retry: () => void;
} {
  const { db, mode, selection, supabase } = useStore();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<FleetState | null>(null);
  const key = `${selection.companyId}:${projectId}:${attempt}`;
  const demoMachines = useMemo(() => mode === "supabase" || !projectId ? [] : machineryUsageMachines(db, projectId), [db, mode, projectId]);

  useEffect(() => {
    if (mode !== "supabase" || !selection.companyId || !projectId) return;
    let current = true;
    supabase.rpc("daily_usage_fleet", { target_project_id: projectId }).then(({ data, error }) => {
      if (!current) return;
      if (error) {
        setState({ key, machines: [], error: error.message });
        return;
      }
      const parsed = z.array(fleetRowSchema).safeParse(data);
      if (!parsed.success) {
        setState({ key, machines: [], error: "The site fleet could not be read. Retry the page." });
        return;
      }
      setState({ key, machines: parsed.data.map(row => ({
        id: row.id, name: row.name, status: row.status, meterUnit: row.meter_unit,
      })), error: "" });
    });
    return () => { current = false; };
  }, [mode, selection.companyId, projectId, supabase, key]);

  if (mode !== "supabase" || !projectId) return { machines: demoMachines, loading: false, error: "", retry: () => setAttempt(value => value + 1) };
  return {
    machines: state?.key === key ? state.machines : [],
    loading: state?.key !== key,
    error: state?.key === key ? state.error : "",
    retry: () => setAttempt(value => value + 1),
  };
}
