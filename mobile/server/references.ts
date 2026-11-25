import { linkedMetricChoices } from "@/lib/linked-metric";
import { machineFromRow } from "@/lib/supabase/machinery";
import { customEntryFromRow, employeeFromRow, versionedEntryFromRow } from "@/lib/supabase/operations";
import { readAllRows } from "@/lib/supabase/read-all";
import type { ReferenceItem } from "../shared/contracts";
import { ApiError } from "./errors";
import { readTracking, referenceMetrics, type Client, type SiteContext } from "./workspace";

export async function references(client: Client, context: SiteContext, metricId: string | null): Promise<ReferenceItem[]> {
  const { db, items } = await readTracking(client, context);
  const metric = items.find(item => item.id === metricId);
  const projectId = context.site.id;
  const companyId = context.companyId;
  const custom = metric?.id.startsWith("custom:") ? db.customTrackingDefinitions.find(row => row.id === metric.id.slice(7)) : null;
  if (!metric || !(referenceMetrics.has(metric.id) || custom?.metricRole === "register")) {
    throw new ApiError(403, "This reference list is unavailable for this site.");
  }
  if (metric.id === "stores") {
    const { data } = await readAllRows((from, to) => client.from("store_items").select("id,name,status", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", projectId).order("id").range(from, to));
    return data.map(row => ({ id: row.id, label: row.name, active: row.status === "active" }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  }
  if (custom) {
    const { data } = await readAllRows((from, to) => client.from("custom_tracking_entries").select("*", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", projectId).eq("definition_id", custom.id)
      .is("archived_at", null).order("id").range(from, to));
    db.customTrackingEntries = data.map(customEntryFromRow);
  } else {
    const configured = readAllRows((from, to) => client.from("default_tracking_entries").select("*", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", projectId).eq("metric_id", metric.id).order("id").range(from, to));
    if (metric.id === "machinery") {
      const [legacy, entries] = await Promise.all([
        readAllRows((from, to) => client.from("machines").select("*", { count: "exact" })
          .eq("organization_id", companyId).eq("project_id", projectId).order("id").range(from, to)),
        configured,
      ]);
      db.machines = legacy.data.map(machineFromRow);
      db.defaultTrackingEntries = entries.data.map(versionedEntryFromRow);
    } else {
      const [legacy, entries] = await Promise.all([
        readAllRows((from, to) => client.from("technical_employees").select("*", { count: "exact" })
          .eq("organization_id", companyId).eq("project_id", projectId)
          .eq("employee_type", metric.id === "employees" ? "technical" : "non_technical").order("id").range(from, to)),
        configured,
      ]);
      db.employees = legacy.data.map(employeeFromRow);
      db.defaultTrackingEntries = entries.data.map(versionedEntryFromRow);
    }
  }
  const byId = new Map(linkedMetricChoices(db, projectId, metric.id).map(({ id, label, active }) => [id, { id, label, active }]));
  return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}
