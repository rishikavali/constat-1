import { labourZonesSchema } from "../../../shared/labour-zones-schema";
import { entryRuleMessage } from "@/lib/entry-edit-window";
import { customTrackingConfigurationSchema } from "@/lib/custom-tracking";
import { versionedTrackingEntrySchema } from "@/lib/versioned-tracking";
import type {
  Collection,
  Database as LocalDatabase,
  RecordFor,
} from "@/lib/models";
import type {
  CustomTrackingDefinition,
  CustomTrackingEntry,
} from "@/lib/custom-tracking";
import { createClient } from "./client";
import { trackingWorkspaceSchema, upgradeTrackingWorkspace } from "@/lib/tracking-workspace";
import type { Database } from "./database.types";
import { trackingValuesFromRow } from "@/lib/default-tracking";
import { validateWorkItemQuantity, type WorkItemRateEvent } from "@/lib/work-sheet";
import { MACHINERY_USAGE_METRIC } from "@/lib/machinery-usage";

export type CloudDomain =
  | "machinery"
  | "workforce"
  | "customTracking"
  | "materials"
  | "costs"
  | "issues";

export type CloudCollection = Exclude<
  Collection,
  | "companies"
  | "projects"
  | "machines"
  | "workActivities"
  | "workLogs"
  | "workItemRateEvents"
>;

export const collectionDomain: Record<CloudCollection, CloudDomain> = {
  diesel: "costs",
  employees: "workforce",
  attendance: "workforce",
  labour: "workforce",
  transactions: "materials",
  storeItems: "materials",
  storeUsage: "materials",
  accountCategories: "costs",
  accounts: "costs",
  issues: "issues",
  concrete: "materials",
  customTrackingDefinitions: "customTracking",
  customTrackingEntries: "customTracking",
  trackingWorkspaces: "customTracking",
  defaultTrackingEntries: "customTracking",
};

type Client = ReturnType<typeof createClient>;
type Tables = Database["public"]["Tables"];

export function workItemRateEventFromRow(row: Tables["work_item_rate_events"]["Row"]): WorkItemRateEvent {
  return { id: row.id, projectId: row.project_id, definitionId: row.definition_id,
    unit: row.unit, rate: Number(row.rate), effectiveAt: row.effective_at };
}

const activeStatus = { active: "Active", inactive: "Inactive" } as const;
const databaseActiveStatus = { Active: "active", Inactive: "inactive" } as const;
const storeItemStatus = { ...activeStatus, maintenance: "Maintenance" } as const;
const databaseStoreItemStatus = { ...databaseActiveStatus, Maintenance: "maintenance" } as const;
const attendanceStatus = { present: "Present", absent: "Absent" } as const;
const materialKind = {
  steel: "Steel",
  cement: "Cement",
  coarse_aggregate: "Coarse Aggregate",
  fine_aggregate: "Fine Aggregate",
} as const;
const databaseMaterialKind = {
  Steel: "steel",
  Cement: "cement",
  "Coarse Aggregate": "coarse_aggregate",
  "Fine Aggregate": "fine_aggregate",
} as const;
const transactionType = { received: "Received", consumed: "Consumed" } as const;
const databaseTransactionType = { Received: "received", Consumed: "consumed" } as const;
const consumptionArea = {
  foundation: "Foundation",
  structural: "Structural",
  super_structural: "Super Structural",
} as const;
const databaseConsumptionArea = {
  Foundation: "foundation",
  Structural: "structural",
  "Super Structural": "super_structural",
} as const;
const accountType = { expense: "Expense", receipt: "Receipt" } as const;
const databaseAccountType = { Expense: "expense", Receipt: "receipt" } as const;
const paymentMode = {
  cash: "Cash",
  upi: "UPI",
  bank_transfer: "Bank Transfer",
  cheque: "Cheque",
  other: "Other",
} as const;
const databasePaymentMode = {
  Cash: "cash",
  UPI: "upi",
  "Bank Transfer": "bank_transfer",
  Cheque: "cheque",
  Other: "other",
} as const;
const issueType = {
  machinery_breakdown: "Machinery Breakdown",
  store_equipment_breakdown: "Store Equipment Breakdown",
  safety: "Safety",
  quality: "Quality",
  material: "Material",
  site_condition: "Site Condition",
  other: "Other",
} as const;
const databaseIssueType = {
  "Machinery Breakdown": "machinery_breakdown",
  "Store Equipment Breakdown": "store_equipment_breakdown",
  Safety: "safety",
  Quality: "quality",
  Material: "material",
  "Site Condition": "site_condition",
  Other: "other",
} as const;
const severity = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
} as const;
const databaseSeverity = {
  Low: "low",
  Medium: "medium",
  High: "high",
  Critical: "critical",
} as const;
const issueStatus = {
  open: "Open",
  in_progress: "In Progress",
  resolved: "Resolved",
} as const;
const databaseIssueStatus = {
  Open: "open",
  "In Progress": "in_progress",
  Resolved: "resolved",
} as const;

const optional = (value: string) => value.trim() || null;
const timestamps = (row: { created_at: string; updated_at: string; tracking_values?:unknown; entry_created_at?:string | null }) => ({
  ...trackingValuesFromRow(row),
  entryCreatedAt: row.entry_created_at ? new Date(row.entry_created_at).toISOString() : null,
  createdAt: new Date(row.created_at).toISOString(),
  updatedAt: new Date(row.updated_at).toISOString(),
});

export function employeeFromRow(
  row: Tables["technical_employees"]["Row"],
): RecordFor<"employees"> {
  return {
    id: row.id,
    projectId: row.project_id,
    employeeType: row.employee_type === "non_technical" ? "Non-Technical" : "Technical",
    name: row.name,
    designation: row.designation,
    code: row.employee_code ?? "",
    status: activeStatus[row.status],
    ...timestamps(row),
  };
}

export function attendanceFromRow(
  row: Tables["technical_attendance"]["Row"],
): RecordFor<"attendance"> {
  return {
    id: row.id,
    projectId: row.project_id,
    employeeId: row.employee_id,
    date: row.record_date,
    status: attendanceStatus[row.status],
    notes: row.notes ?? "",
    ...timestamps(row),
  };
}

export function labourFromRow(
  row: Tables["labour_attendance"]["Row"],
): RecordFor<"labour"> {
  return {
    id: row.id,
    projectId: row.project_id,
    date: row.record_date,
    count: row.labour_count,
    labourZones: row.labour_zones == null ? undefined : labourZonesSchema.parse(row.labour_zones),
    notes: row.notes ?? "",
    ...timestamps(row),
  };
}

export function materialFromRow(
  row: Tables["material_transactions"]["Row"],
): RecordFor<"transactions"> {
  return {
    id: row.id,
    projectId: row.project_id,
    material: materialKind[row.material],
    type: transactionType[row.transaction_type],
    quantity: row.quantity,
    date: row.record_date,
    supplier: row.supplier ?? "",
    reference: row.reference ?? "",
    vehicle: row.vehicle ?? "",
    area: row.consumption_area ? consumptionArea[row.consumption_area] : "",
    legacyAreaMissing: row.legacy_area_missing,
    notes: row.notes ?? "",
    ...timestamps(row),
  };
}

export function storeItemFromRow(
  row: Tables["store_items"]["Row"],
): RecordFor<"storeItems"> {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    category: row.category ?? "",
    specification: row.specification ?? "",
    totalQuantity: row.total_quantity,
    unit: row.unit,
    status: storeItemStatus[row.status],
    notes: row.notes ?? "",
    ...timestamps(row),
  };
}

export function storeUsageFromRow(
  row: Tables["store_usage"]["Row"],
): RecordFor<"storeUsage"> {
  return {
    id: row.id,
    projectId: row.project_id,
    storeItemId: row.store_item_id,
    date: row.record_date,
    used: row.used ? "Yes" : "No",
    quantity: row.quantity,
    team: row.team ?? "",
    workArea: row.work_area ?? "",
    notes: row.notes ?? "",
    ...timestamps(row),
  };
}

export function concreteFromRow(
  row: Tables["concrete_consumption"]["Row"],
): RecordFor<"concrete"> {
  return {
    id: row.id,
    projectId: row.project_id,
    date: row.record_date,
    quantity: row.quantity,
    area: consumptionArea[row.consumption_area],
    grade: row.grade ?? "",
    pourLocation: row.pour_location ?? "",
    notes: row.notes ?? "",
    ...timestamps(row),
  };
}

export function accountCategoryFromRow(
  row: Tables["account_categories"]["Row"],
): RecordFor<"accountCategories"> {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    status: activeStatus[row.status],
    ...timestamps(row),
  };
}

export function accountFromRow(
  row: Tables["account_entries"]["Row"],
): RecordFor<"accounts"> {
  return {
    id: row.id,
    projectId: row.project_id,
    entryNumber: row.entry_number,
    date: row.record_date,
    type: accountType[row.entry_type],
    categoryId: row.category_id ?? "",
    description: row.description,
    amount: row.amount,
    paymentMode: row.payment_mode ? paymentMode[row.payment_mode] : "",
    party: row.party ?? "",
    reference: row.reference ?? "",
    photo: row.photo ?? "",
    notes: row.notes ?? "",
    ...timestamps(row),
  };
}

export function dieselFromRow(
  row: Tables["diesel_logs"]["Row"],
): RecordFor<"diesel"> {
  return {
    id: row.id,
    projectId: row.project_id,
    machineId: row.machine_id,
    date: row.record_date,
    litres: row.litres,
    costPerLitre: row.cost_per_litre,
    amount: row.total_amount,
    meterReading: row.meter_reading,
    meterUnit: row.meter_unit ?? "",
    photo: row.meter_photo,
    billPhoto: row.bill_photo ?? "",
    legacyMissingBill: row.legacy_missing_bill,
    notes: row.notes ?? "",
    ...timestamps(row),
  };
}

export function issueFromRow(
  row: Tables["site_issues"]["Row"],
): RecordFor<"issues"> {
  return {
    id: row.id,
    projectId: row.project_id,
    date: row.record_date,
    time: row.recorded_time?.slice(0, 5) ?? "",
    type: row.type ? issueType[row.type] : "",
    title: row.title,
    description: row.description,
    severity: row.severity ? severity[row.severity] : "",
    status: issueStatus[row.status],
    machineId: row.machine_id ?? "",
    storeItemId: row.store_item_id ?? "",
    location: row.location ?? "",
    reportedBy: row.reported_by_name ?? "",
    photo: row.photo ?? "",
    resolutionNotes: row.resolution_notes ?? "",
    resolvedDate: row.resolved_date ?? "",
    resolvedAt: row.resolved_at,
    assignedTo: row.assigned_to ?? "",
    assignedToName: row.assigned_to_name ?? "",
    targetResolutionDate: row.target_resolution_date ?? "",
    resolvedBy: row.resolved_by ?? "",
    resolvedByName: row.resolved_by_name ?? "",
    ...timestamps(row),
  };
}

export function customDefinitionFromRow(
  row: Tables["custom_tracking_definitions"]["Row"],
): CustomTrackingDefinition {
  return {
    serverUpdatedAt: row.updated_at,
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    description: row.description ?? "",
    metricRole: row.metric_role ?? "activity",
    dataType: row.data_type,
    hasRecordedHistory: row.has_recorded_history,
    version: row.configuration_version ?? 1,
    configurationVersions: Array.isArray(row.configuration_versions) ? row.configuration_versions.map(v => customTrackingConfigurationSchema.parse(v)) : undefined,
    parameters: Array.isArray(row.parameters) && row.parameters.length ? row.parameters as unknown as CustomTrackingDefinition["parameters"] : undefined,
    unit: row.unit ?? "",
    showOnDashboard: row.show_on_dashboard,
    status: activeStatus[row.status],
    ...timestamps(row),
  };
}

export function customEntryFromRow(
  row: Tables["custom_tracking_entries"]["Row"],
): CustomTrackingEntry {
  const value =
    row.number_value !== null
      ? String(row.number_value)
      : row.text_value !== null
        ? row.text_value
        : row.boolean_value !== null
          ? row.boolean_value
            ? "Yes"
            : "No"
          : (row.date_value ?? "");
  return {
    id: row.id,
    projectId: row.project_id,
    definitionId: row.definition_id,
    definition: row.definition_snapshot ? customTrackingConfigurationSchema.parse(row.definition_snapshot) : undefined,
    ...(row.parameter_values ? { values: row.parameter_values as Record<string, string> } : {}),
    archivedAt: row.archived_at ?? null,
    date: row.record_date,
    value,
    ...timestamps(row),
  };
}

function commonInsert(record: { id: string; projectId: string }, organizationId: string) {
  return {
    id: record.id,
    organization_id: organizationId,
    project_id: record.projectId,
  };
}

function accountFields(value: RecordFor<"accounts">) {
  return {
    record_date: value.date,
    entry_type: databaseAccountType[value.type],
    category_id: optional(value.categoryId),
    description: value.description.trim(),
    amount: value.amount,
    payment_mode: value.paymentMode ? databasePaymentMode[value.paymentMode] : null,
    party: optional(value.party),
    reference: optional(value.reference),
    photo: optional(value.photo),
    notes: optional(value.notes),
  };
}

export class UnconfirmedExpenseSave extends Error {}

export async function saveNewCloudExpense(
  supabase: Client, expense: RecordFor<"accounts">, organizationId: string, retry: boolean,
) {
  const fields = { ...commonInsert(expense, organizationId), ...accountFields(expense) };
  if (retry) {
    const { data: saved, error } = await supabase.from("account_entries").select("*")
      .eq("id", expense.id).eq("organization_id", organizationId).eq("project_id", expense.projectId).maybeSingle();
    if (error) throw new UnconfirmedExpenseSave("Could not check whether this expense was saved. Try again.");
    if (saved) {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new UnconfirmedExpenseSave("Could not verify the signed-in account. Try again.");
      // account_entries.amount stores six decimal places.
      const amount = Number(fields.amount.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 6 }));
      const expected = { ...fields, amount, created_by: user.id };
      const keys = Object.keys(expected) as (keyof typeof expected)[];
      if (!keys.every(key => saved[key] === expected[key])) {
        throw new UnconfirmedExpenseSave("The saved expense differs from this draft. Review it in Daily Expenses before making any changes.");
      }
      return accountFromRow(saved);
    }
  }

  const result = await supabase.from("account_entries").insert({ ...fields, entry_number: "AUTO" }).select("*").single();
  if (result.error && result.status >= 400 && result.status < 500 && result.status !== 408 && result.error.code !== "23505") {
    throw result.error;
  }
  if (result.error || !result.data) {
    throw new UnconfirmedExpenseSave("Could not confirm the expense was saved. Select Save expense to check and retry.");
  }
  return accountFromRow(result.data);
}

export function versionedEntryFromRow(row: Tables["default_tracking_entries"]["Row"]) {
 return versionedTrackingEntrySchema.parse({id:row.id,projectId:row.project_id,metricId:row.metric_id,definition:row.definition,values:row.field_values,date:row.record_date,workTypeId:row.work_type_id??undefined,workSheetId:row.work_sheet_id??undefined,diaryPhotos:row.metric_id==="daily-work-notes"?row.diary_photos:undefined,labourZones:row.labour_zones??undefined,meterPhotos:row.metric_id==="daily-machinery-usage"?row.meter_photos:undefined,meterUnit:row.meter_unit??undefined,...timestamps(row)});
}
export function trackingWorkspaceFromRow(row: Tables["project_tracking_workspaces"]["Row"]) {
  return upgradeTrackingWorkspace(trackingWorkspaceSchema.parse({
    serverUpdatedAt: row.updated_at,
    id: row.id, projectId: row.project_id, defaultsVersion: row.defaults_version === 2 ? 2 : undefined, hiddenItems: row.hidden_items,
    customItems: row.custom_items, groups: row.tracking_groups ?? [], hiddenGroups: row.hidden_groups ?? [], deletedItems: row.deleted_items ?? [], deletedGroups: row.deleted_groups ?? [], defaultGroupOverrides:row.default_group_overrides ?? [],defaultMetricOverrides:row.default_metric_overrides ?? [],defaultMetricVersions:row.default_metric_versions??[], ...timestamps(row),
  }));
}

async function resultOrThrow<T>(result: { data: T | null; error: { message: string; code?: string } | null }) {
  if (result.error) throw result.error;
  if (!result.data) throw new Error("The saved record was not returned.");
  return result.data;
}

export async function saveCloudRecord<K extends CloudCollection>(
  supabase: Client,
  collection: K,
  record: RecordFor<K>,
  organizationId: string,
  definitions: CustomTrackingDefinition[],
  exists: boolean,
  expectedRevision?: string,
): Promise<RecordFor<K>> {
  // A field app may retry a correction after reconnecting. Match the exact
  // loaded revision so another user's intervening change cannot be overwritten.
  const atRevision = <Q extends { match: (scope: Record<string, unknown>) => Q }>(query: Q) =>
    expectedRevision ? query.match({ organization_id: organizationId, project_id: record.projectId, updated_at: expectedRevision }) : query;
  switch (collection) {
    case "defaultTrackingEntries": {
      const value=versionedTrackingEntrySchema.parse(record);
      const payload={definition:value.definition,field_values:value.values,record_date:value.date,work_type_id:value.workTypeId??null,work_sheet_id:value.workSheetId??null,diary_photos:value.metricId==="daily-work-notes"?(value.diaryPhotos??[]):[],meter_unit:value.metricId==="diesel"?(value.meterUnit??null):null};
      const fields = { ...payload,
        ...(value.metricId === "daily-machinery-usage" && value.meterPhotos !== undefined ? { meter_photos: value.meterPhotos } : {}),
        ...(value.metricId === "labour" && value.labourZones !== undefined ? { labour_zones: value.labourZones } : {}),
      };
      const query=exists?supabase.from("default_tracking_entries").update(fields).eq("id",value.id).eq("project_id",value.projectId):supabase.from("default_tracking_entries").insert({...fields,id:value.id,organization_id:organizationId,project_id:value.projectId,metric_id:value.metricId});
      try {
        return versionedEntryFromRow(await resultOrThrow(await atRevision(query).select("*").single())) as RecordFor<K>;
      } catch (error) {
        if (value.metricId !== "daily-machinery-usage") throw error;
        // The browser retains the row ID and photo paths when retrying a batch.
        const { data } = await supabase.from("default_tracking_entries").select("*")
          .match({ id: value.id, organization_id: organizationId, project_id: value.projectId, metric_id: value.metricId }).maybeSingle();
        if (!data || data.record_date !== value.date) throw error;
        const stored = versionedEntryFromRow(data);
        if (Object.keys(stored.values).length !== Object.keys(value.values).length ||
            !Object.entries(value.values).every(([key, item]) => stored.values[key] === item) ||
            (value.meterPhotos && (stored.meterPhotos?.openingPhoto !== value.meterPhotos.openingPhoto ||
              stored.meterPhotos?.closingPhoto !== value.meterPhotos.closingPhoto))) throw error;
        return stored as RecordFor<K>;
      }
    }
    case "trackingWorkspaces": {
      const value = upgradeTrackingWorkspace(trackingWorkspaceSchema.parse(record));
      const payload = {
        ...commonInsert(value, organizationId),
        defaults_version: value.defaultsVersion ?? 2, hidden_items: value.hiddenItems, custom_items: value.customItems,
        tracking_groups: value.groups ?? [], hidden_groups: value.hiddenGroups ?? [], deleted_items: value.deletedItems ?? [], deleted_groups: value.deletedGroups ?? [],
        default_group_overrides:value.defaultGroupOverrides??[],default_metric_overrides:value.defaultMetricOverrides??[],
      };
      // An older tab must not undo another administrator's names, visibility,
      // placement or template edits. A first-save race must fail, not upsert.
      const query = value.serverUpdatedAt
        ? supabase.from("project_tracking_workspaces").update(payload).eq("id", value.id).eq("updated_at", value.serverUpdatedAt)
        : supabase.from("project_tracking_workspaces").insert(payload);
      const result = await query.select("*").maybeSingle();
      if ((!result.error && !result.data) || result.error?.code === "23505")
        throw new Error("This site's configuration changed in another session. Reload Tracking setup before saving; your changes have not overwritten it.");
      const row = await resultOrThrow(result);
      return trackingWorkspaceFromRow(row) as RecordFor<K>;
    }
    case "employees": {
      const value = record as RecordFor<"employees">;
      const payload = {
        ...commonInsert(value, organizationId),
        ...(value.trackingValues?{tracking_values:value.trackingValues}:{}),
        name: value.name.trim(),
        designation: value.designation.trim(),
        employee_type: value.employeeType === "Non-Technical" ? "non_technical" as const : "technical" as const,
        employee_code: optional(value.code),
        status: databaseActiveStatus[value.status],
      };
      const query = exists
        ? supabase.from("technical_employees").update(payload).eq("id", value.id)
        : supabase.from("technical_employees").insert(payload);
      return employeeFromRow(await resultOrThrow(await query.select("*").single())) as RecordFor<K>;
    }
    case "attendance": {
      if (!exists) throw new Error("Mark new attendance using the daily attendance form.");
      const value = record as RecordFor<"attendance">;
      const result = await supabase.from("technical_attendance")
        .update({ status: value.status === "Present" ? "present" : "absent", notes: optional(value.notes) })
        .eq("id", value.id).eq("organization_id", organizationId).eq("project_id", value.projectId)
        .select("*").single();
      return attendanceFromRow(await resultOrThrow(result)) as RecordFor<K>;
    }
    case "labour": {
      const value = record as RecordFor<"labour">;
      const payload = {
        ...commonInsert(value, organizationId),
        ...(value.trackingValues?{tracking_values:value.trackingValues}:{}),
        record_date: value.date,
        labour_count: value.count,
        ...(value.labourZones !== undefined ? { labour_zones: value.labourZones } : {}),
        notes: optional(value.notes),
      };
      const query = exists
        ? supabase.from("labour_attendance").update(payload).eq("id", value.id)
        : supabase.from("labour_attendance").insert(payload);
      return labourFromRow(await resultOrThrow(await atRevision(query).select("*").single())) as RecordFor<K>;
    }
    case "transactions": {
      const value = record as RecordFor<"transactions">;
      const payload = {
        ...commonInsert(value, organizationId),
        ...(value.trackingValues?{tracking_values:value.trackingValues}:{}),
        material: databaseMaterialKind[value.material],
        transaction_type: databaseTransactionType[value.type],
        quantity: value.quantity,
        record_date: value.date,
        supplier: optional(value.supplier),
        reference: optional(value.reference),
        vehicle: optional(value.vehicle),
        consumption_area: value.area ? databaseConsumptionArea[value.area] : null,
        legacy_area_missing: value.legacyAreaMissing,
        notes: optional(value.notes),
      };
      const query = exists
        ? supabase.from("material_transactions").update(payload).eq("id", value.id)
        : supabase.from("material_transactions").insert(payload);
      return materialFromRow(await resultOrThrow(await atRevision(query).select("*").single())) as RecordFor<K>;
    }
    case "storeItems": {
      const value = record as RecordFor<"storeItems">;
      const payload = {
        ...commonInsert(value, organizationId),
        name: value.name.trim(),
        category: optional(value.category),
        specification: optional(value.specification),
        total_quantity: value.totalQuantity,
        unit: value.unit.trim(),
        status: databaseStoreItemStatus[value.status],
        notes: optional(value.notes),
      };
      const query = exists
        ? supabase.from("store_items").update(payload).eq("id", value.id)
        : supabase.from("store_items").insert(payload);
      return storeItemFromRow(await resultOrThrow(await query.select("*").single())) as RecordFor<K>;
    }
    case "storeUsage": {
      const value = record as RecordFor<"storeUsage">;
      const payload = {
        ...commonInsert(value, organizationId),
        ...(value.trackingValues?{tracking_values:value.trackingValues}:{}),
        store_item_id: value.storeItemId,
        record_date: value.date,
        used: value.used === "Yes",
        quantity: value.quantity,
        team: optional(value.team),
        work_area: optional(value.workArea),
        notes: optional(value.notes),
      };
      const query = exists
        ? supabase.from("store_usage").update(payload).eq("id", value.id)
        : supabase.from("store_usage").insert(payload);
      return storeUsageFromRow(await resultOrThrow(await atRevision(query).select("*").single())) as RecordFor<K>;
    }
    case "concrete": {
      const value = record as RecordFor<"concrete">;
      const payload = {
        ...commonInsert(value, organizationId),
        record_date: value.date,
        quantity: value.quantity,
        consumption_area: databaseConsumptionArea[value.area],
        grade: optional(value.grade),
        pour_location: optional(value.pourLocation),
        notes: optional(value.notes),
      };
      const query = exists
        ? supabase.from("concrete_consumption").update(payload).eq("id", value.id)
        : supabase.from("concrete_consumption").insert(payload);
      return concreteFromRow(await resultOrThrow(await query.select("*").single())) as RecordFor<K>;
    }
    case "accountCategories": {
      const value = record as RecordFor<"accountCategories">;
      const payload = {
        ...commonInsert(value, organizationId),
        name: value.name.trim(),
        status: databaseActiveStatus[value.status],
      };
      const query = exists
        ? supabase.from("account_categories").update(payload).eq("id", value.id)
        : supabase.from("account_categories").insert(payload);
      return accountCategoryFromRow(await resultOrThrow(await query.select("*").single())) as RecordFor<K>;
    }
    case "accounts": {
      const value = record as RecordFor<"accounts">;
      const payload = {
        ...commonInsert(value, organizationId),
        ...(value.trackingValues?{tracking_values:value.trackingValues}:{}),
        ...(!exists ? { entry_number: "AUTO" } : {}),
        ...accountFields(value),
      };
      const query = exists
        ? supabase.from("account_entries").update(payload).eq("id", value.id)
        : supabase.from("account_entries").insert(payload);
      return accountFromRow(await resultOrThrow(await atRevision(query).select("*").single())) as RecordFor<K>;
    }
    case "diesel": {
      const value = record as RecordFor<"diesel">;
      const payload = {
        ...commonInsert(value, organizationId),
        ...(value.trackingValues?{tracking_values:value.trackingValues}:{}),
        machine_id: value.machineId,
        record_date: value.date,
        litres: value.litres,
        cost_per_litre: value.costPerLitre,
        total_amount: value.amount ?? null,
        meter_reading: value.meterReading,
        meter_unit: value.meterUnit || null,
        meter_photo: value.photo,
        bill_photo: optional(value.billPhoto),
        legacy_missing_bill: value.legacyMissingBill,
        notes: optional(value.notes),
      };
      const query = exists
        ? supabase.from("diesel_logs").update(payload).eq("id", value.id)
        : supabase.from("diesel_logs").insert(payload);
      return dieselFromRow(await resultOrThrow(await query.select("*").single())) as RecordFor<K>;
    }
    case "issues": {
      const value = record as RecordFor<"issues">;
      const payload = {
        ...commonInsert(value, organizationId),
        ...(value.trackingValues?{tracking_values:value.trackingValues}:{}),
        record_date: value.date,
        recorded_time: optional(value.time),
        type: value.type ? databaseIssueType[value.type] : null,
        title: value.title.trim(),
        description: value.description.trim(),
        severity: value.severity ? databaseSeverity[value.severity] : null,
        status: databaseIssueStatus[value.status],
        machine_id: optional(value.machineId),
        store_item_id: optional(value.storeItemId),
        location: optional(value.location),
        // The server assigns the authenticated reporter on insert and preserves it on edits.
        photo: optional(value.photo),
        resolution_notes: optional(value.resolutionNotes),
        resolved_date: optional(value.resolvedDate),
        ...(value.assignedTo !== undefined ? { assigned_to: optional(value.assignedTo) } : {}),
        ...(value.targetResolutionDate !== undefined ? { target_resolution_date: optional(value.targetResolutionDate) } : {}),
      };
      const query = exists
        ? supabase.from("site_issues").update(payload).eq("id", value.id)
        : supabase.from("site_issues").insert(payload);
      return issueFromRow(await resultOrThrow(await atRevision(query).select("*").single())) as RecordFor<K>;
    }
    case "customTrackingDefinitions": {
      const value = record as CustomTrackingDefinition;
      const payload = {
        ...commonInsert(value, organizationId),
        name: value.name.trim(),
        description: optional(value.description),
        metric_role: value.metricRole,
        data_type: value.dataType,
        parameters: value.parameters ?? [],
        unit: optional(value.unit),
        show_on_dashboard: value.showOnDashboard,
        status: databaseActiveStatus[value.status],
      };
      const query = exists
        ? supabase.from("custom_tracking_definitions").update(payload).eq("id", value.id)
        : supabase.from("custom_tracking_definitions").insert(payload);
      return customDefinitionFromRow(await resultOrThrow(await query.select("*").single())) as RecordFor<K>;
    }
    case "customTrackingEntries": {
      const value = record as CustomTrackingEntry;
      const definition = definitions.find((row) => row.id === value.definitionId);
      if (!definition) throw new Error("Choose a custom tracking parameter belonging to this project.");
      validateWorkItemQuantity(definition, value);
      const configuration = value.definition ?? definition;
      const typed = {
        number_value: !value.values && configuration.dataType === "number" ? Number(value.value) : null,
        text_value: !value.values && configuration.dataType === "text" ? value.value.trim() : null,
        boolean_value:
          !value.values && configuration.dataType === "yes_no" ? value.value === "Yes" : null,
        date_value: !value.values && configuration.dataType === "date" ? value.value : null,
      };
      const payload = {
        ...commonInsert(value, organizationId),
        definition_id: value.definitionId,
        record_date: value.date,
        parameter_values: value.values ?? null,
        archived_at: value.archivedAt ?? null,
        ...(value.definition ? {definition_snapshot: value.definition} : {}),
        ...typed,
      };
      const query = exists
        ? supabase.from("custom_tracking_entries").update(payload).eq("id", value.id)
        : supabase.from("custom_tracking_entries").insert(payload);
      return customEntryFromRow(await resultOrThrow(await atRevision(query).select("*").single())) as RecordFor<K>;
    }
  }
}

const collectionTable = {
  employees: "technical_employees",
  attendance: "technical_attendance",
  labour: "labour_attendance",
  transactions: "material_transactions",
  storeItems: "store_items",
  storeUsage: "store_usage",
  concrete: "concrete_consumption",
  accountCategories: "account_categories",
  accounts: "account_entries",
  diesel: "diesel_logs",
  issues: "site_issues",
  customTrackingDefinitions: "custom_tracking_definitions",
  customTrackingEntries: "custom_tracking_entries",
  trackingWorkspaces: "project_tracking_workspaces",
  defaultTrackingEntries: "default_tracking_entries",
} as const;

export async function deleteCloudRecord(
  supabase: Client,
  collection: CloudCollection,
  id: string,
  organizationId: string,
  projectId: string,
  metricId?: string,
) {
  if (collection === "customTrackingEntries" || collection === "trackingWorkspaces")
    throw new Error("Custom Tracking history cannot be deleted.");
  if (collection === "attendance") {
    const { error } = await supabase.rpc("delete_technical_attendance_mark", {
      target_project_id: projectId,
      target_record_id: id,
    });
    if (error) throw error;
    return;
  }
  if (collection === "defaultTrackingEntries") {
    if (metricId !== MACHINERY_USAGE_METRIC && metricId !== "daily-work-notes" && metricId !== "stores" && metricId !== "attendance")
      throw new Error("This tracking record cannot be deleted.");
    const { data, error } = await supabase.from("default_tracking_entries").delete()
      .eq("id", id).eq("organization_id", organizationId).eq("project_id", projectId)
      .eq("metric_id", metricId).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("This record is unavailable or you no longer have permission to delete it.");
    return;
  }
  const result = await supabase
    .from(collectionTable[collection])
    .delete()
    .eq("id", id)
    .eq("organization_id", organizationId)
    .eq("project_id", projectId)
    .select("id")
    .single();
  if (result.error) throw result.error;
}

export function operationalErrorMessage(error: unknown) {
  const value = error as { code?: string; message?: string };
  if (entryRuleMessage(value.message)) return entryRuleMessage(value.message)!;
  if (value.code === "23503")
    return "This record has related site history. Deactivate it instead of deleting it.";
  if (value.code === "23505" && (value.message?.includes("Labour count already exists") || value.message?.includes("labour_attendance_unique")))
    return "Labour count already exists for this site and date. Edit the existing count.";
  if (value.code === "23505")
    return "A matching record already exists for this site.";
  if (value.code === "23514" || value.message?.includes("invalid"))
    return value.message || "One or more values are invalid.";
  if (value.code === "42501" || value.code === "PGRST301")
    return "You do not have permission to change this record.";
  return value.message || "The record could not be saved. Please try again.";
}

export function cloudLoadFailure(error: unknown) {
  return {
    data: {} as CloudDomainData,
    loading: false,
    error: operationalErrorMessage(error),
  };
}

export type CloudDomainData = Partial<LocalDatabase>;
