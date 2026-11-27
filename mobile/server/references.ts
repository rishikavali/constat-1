import { kolkataDay } from "@/lib/dashboard-date-range";
import { employeeRegisterRows, employeeRegisters } from "@/lib/employee-register";
import { machineRegisterFields, machineRegisterValue, siteMachineRecords } from "@/lib/machine-register";
import { linkedMetricChoices } from "@/lib/linked-metric";
import { machineFromRow } from "@/lib/supabase/machinery";
import { customEntryFromRow, employeeFromRow, versionedEntryFromRow } from "@/lib/supabase/operations";
import { readAllRows } from "@/lib/supabase/read-all";
import type { ReferenceItem, ReferenceRegister, RegisterColumn } from "../shared/contracts";
import { ApiError } from "./errors";
import { readTracking, referenceMetrics, type Client, type SiteContext } from "./workspace";

type Tracking = Awaited<ReturnType<typeof readTracking>>;

async function readReference(client: Client, context: SiteContext, { db, items }: Tracking, metricId: string | null): Promise<ReferenceItem[]> {
  // Existing linked dropdowns use "stores" as their source. Resolve the list
  // through the inventory grant, never through the independent usage grant.
  const metric = items.find(item => item.id === (metricId === "stores" ? "store-items" : metricId));
  const projectId = context.site.id;
  const companyId = context.companyId;
  const custom = metric?.id.startsWith("custom:") ? db.customTrackingDefinitions.find(row => row.id === metric.id.slice(7)) : null;
  if (!metric || !(referenceMetrics.has(metric.id) || custom?.metricRole === "register")) {
    throw new ApiError(403, "This reference list is unavailable for this site.");
  }
  if (metric.id === "store-items") {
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

export async function references(client: Client, context: SiteContext, metricId: string | null) {
  return readReference(client, context, await readTracking(client, context), metricId);
}

// This is the display register, separate from the minimal data given to reference pickers.
export async function referenceRegister(client: Client, context: SiteContext, metricId: string | null): Promise<ReferenceRegister> {
  const tracking = await readTracking(client, context);
  const { db, items } = tracking;
  const projectId = context.site.id;
  if (metricId === "employees") {
    const permitted = employeeRegisters.filter(register => items.some(item => item.id === register.id));
    if (!permitted.length) throw new ApiError(403, "This register is unavailable for this site.");
    const columns: RegisterColumn[] = [
      { key: "name", label: "Employee", width: 112, primary: true },
      { key: "designation", label: "Designation", width: 116 },
      { key: "code", label: "Employee code", width: 110, singleLine: true },
      { key: "status", label: "Status", width: 92, status: true },
    ];
    const sections: ReferenceRegister["sections"] = [];
    for (const register of permitted) {
      await readReference(client, context, tracking, register.id);
      const records = employeeRegisterRows(db, projectId, register).map(({ id, values }) => ({
        id, title: values.name || "Employee", cells: {
          name: values.name ?? "", designation: values.designation ?? "", code: values.code ?? "", status: values.status ?? "",
        },
      }));
      sections.push({ id: register.id, heading: register.heading, columns, records });
    }
    return { sections };
  }
  const choices = await readReference(client, context, tracking, metricId);
  if (metricId === "machinery") {
    const widths = { name: 112, type: 105, identification: 113, meterUnit: 94, status: 92 };
    const columns: RegisterColumn[] = machineRegisterFields.map(({ key, title }) => ({
      key, label: title, width: widths[key], primary: key === "name", singleLine: key === "identification", status: key === "status",
    }));
    const records = [...siteMachineRecords(db, projectId, context.viewIds).values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
      .map(({ id, createdAt, values }) => ({
        id, title: machineRegisterValue(values, "name"), addedOn: kolkataDay(createdAt),
        cells: Object.fromEntries(machineRegisterFields.map(({ key }) => [key, machineRegisterValue(values, key)])),
      }));
    return { sections: [{ id: metricId, columns, records }] };
  }
  return { sections: [{
    id: metricId!,
    columns: [{ key: "name", label: "Name", width: 168, primary: true }, { key: "status", label: "Status", width: 92, status: true }],
    records: choices.map(({ id, label, active }) => ({ id, title: label, cells: { name: label, status: active ? "Active" : "Inactive" } })),
  }] };
}
