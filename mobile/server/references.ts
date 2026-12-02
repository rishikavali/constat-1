import { entryParameterValues, metricParameters } from "@/lib/custom-tracking";
import { kolkataDay } from "@/lib/dashboard-date-range";
import { employeeRegisterRows, employeeRegisters } from "@/lib/employee-register";
import { machineRegisterFields, machineRegisterValue, siteMachineRecords } from "@/lib/machine-register";
import { dropdownFieldLabel, linkedMetricChoices } from "@/lib/linked-metric";
import { machineFromRow } from "@/lib/supabase/machinery";
import { customEntryFromRow, employeeFromRow, versionedEntryFromRow } from "@/lib/supabase/operations";
import { readAllRows } from "@/lib/supabase/read-all";
import type { ReferenceItem, ReferenceRegister, RegisterColumn } from "../shared/contracts";
import { workspaceTrackingItems } from "@/lib/tracking-workspace";
import { ApiError } from "./errors";
import { readTracking, referenceMetrics, writable, type Client, type SiteContext } from "./workspace";

type Tracking = Awaited<ReturnType<typeof readTracking>>;

function requireStoresInventoryAccess(access: Tracking["access"]) {
  if (access.viewIds !== null && !access.viewIds.includes("store-items")) {
    throw new ApiError(403, "You don’t have access to Stores inventory.");
  }
}

async function readReference(client: Client, context: SiteContext, { db, items, access }: Tracking, metricId: string | null): Promise<ReferenceItem[]> {
  const projectId = context.site.id;
  const companyId = context.companyId;
  // Existing linked dropdowns use "stores" as the inventory source.
  if (metricId === "stores" || metricId === "store-items") {
    requireStoresInventoryAccess(access);
    if (!workspaceTrackingItems(db, projectId).some(item => item.id === "stores")) {
      throw new ApiError(403, "This reference list is unavailable for this site.");
    }
    const { data } = await readAllRows((from, to) => client.from("store_items").select("id,name,status", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", projectId).order("id").range(from, to));
    return data.map(row => ({ id: row.id, label: row.name, active: row.status === "active" }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  }
  const metric = items.find(item => item.id === metricId);
  const custom = metric?.id.startsWith("custom:") ? db.customTrackingDefinitions.find(row => row.id === metric.id.slice(7)) : null;
  if (!metric || !(referenceMetrics.has(metric.id) || custom?.metricRole === "register")) {
    throw new ApiError(403, "This reference list is unavailable for this site.");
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
    return { sections, managementPath: permitted.some(register => writable(tracking.access, register.id)) ? "/employees" : undefined };
  }
  if (metricId === "stores" || metricId === "store-items") {
    requireStoresInventoryAccess(tracking.access);
    const { data } = await readAllRows((from, to) => client.from("store_items")
      .select("id,name,category,specification,status,total_quantity,unit,notes", { count: "exact" })
      .eq("organization_id", context.companyId).eq("project_id", projectId).order("id").range(from, to));
    const columns: RegisterColumn[] = [
      { key: "name", label: "Item", width: 152, primary: true },
      { key: "specification", label: "Specification", width: 140 },
      { key: "category", label: "Category", width: 110 },
      { key: "quantity", label: "Total quantity", width: 106, numeric: true },
      { key: "unit", label: "Unit", width: 80 },
      { key: "notes", label: "Notes", width: 140 },
      { key: "status", label: "Status", width: 96, status: true },
    ];
    const records = data.map(row => ({ id: row.id, title: row.name, cells: {
      name: row.name, specification: row.specification ?? "", category: row.category ?? "",
      quantity: new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 }).format(row.total_quantity), unit: row.unit,
      notes: row.notes ?? "", status: row.status === "active" ? "Active" : row.status === "maintenance" ? "Maintenance" : "Inactive",
    } })).sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    return {
      sections: [{ id: "stores", columns, records }],
      managementPath: writable(tracking.access, "store-items") ? "/stores?tab=items" : undefined,
    };
  }
  const choices = await readReference(client, context, tracking, metricId);
  const metric = items.find(item => item.id === metricId);
  const managementPath = metric && writable(tracking.access, metric.id) ? metric.href : undefined;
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
    return { sections: [{ id: metricId, columns, records }], managementPath };
  }
  const definition = db.customTrackingDefinitions.find(row => "custom:" + row.id === metricId);
  const savedEntries = new Map(db.customTrackingEntries.map(row => [row.id, row]));
  const records = choices.map(({ id, label, active }) => {
    const entry = savedEntries.get(id);
    const savedDefinition = entry?.definition ?? definition;
    const values = entry ? entryParameterValues(entry) : {};
    const savedFields = savedDefinition && metricParameters(savedDefinition).map(field => {
      const value = field.dataType === "dropdown"
        ? dropdownFieldLabel(db, projectId, field, values[field.id], tracking.access.viewIds)
        : values[field.id];
      return {
        id: field.id, label: field.name, numeric: field.dataType === "number",
        value: value && field.unit ? `${value} ${field.unit}` : value || "—",
      };
    });
    const status = active ? "Active" : "Inactive";
    return { id, title: label, cells: { name: label, status }, savedFields };
  });
  return { managementPath: definition?.status === "Active" ? managementPath : undefined, sections: [{
    id: metricId!,
    columns: [{ key: "name", label: "Name", width: 168, primary: true }, { key: "status", label: "Status", width: 92, status: true }],
    records,
  }] };
}
