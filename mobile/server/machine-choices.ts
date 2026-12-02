import { readAllRows } from "@/lib/supabase/read-all";
import type { MachineChoice } from "../shared/contracts";
import type { Client, SiteContext } from "./workspace";

export type MachineryMetric = "daily-machinery-usage" | "diesel";
export type FleetMachine = MachineChoice & { meterUnit: "" | "Hours" | "Kilometres"; status: string; configured: boolean };

export async function machineChoices(client: Client, context: SiteContext, metric: MachineryMetric) {
  const { data } = await readAllRows((from, to) => client.rpc("mobile_recording_fleet", {
    target_project_id: context.site.id, target_metric: metric,
  }, { count: "exact" }).order("id").range(from, to));
  const fleet: FleetMachine[] = data.map(row => ({
    id: row.id, name: row.name, type: row.machine_type,
    meterUnit: row.meter_unit === "Hours" || row.meter_unit === "Kilometres" ? row.meter_unit : "",
    status: row.status, configured: row.configured,
  }));
  return fleet.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
