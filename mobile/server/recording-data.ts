import { metricParameters, type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { defaultMetricConfiguration, trackingValuesFromRow, type DefaultMetricId } from "@/lib/default-tracking";
import type { LabourAttendance, MaterialTransaction, RecordFor } from "@/lib/models";
import type { AccountEntry, SiteIssue, StoreUsage } from "@/lib/operations-models";
import type { Database } from "@/lib/supabase/database.types";
import { accountFromRow, attendanceFromRow, customEntryFromRow, issueFromRow, labourFromRow, materialFromRow, storeUsageFromRow,
  versionedEntryFromRow } from "@/lib/supabase/operations";
import { readAllRows } from "@/lib/supabase/read-all";
import { flexibleTemplate, recordDefinition, type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { isWorkItem, WORK_REMOVED } from "@/lib/work-sheet";
import { ApiError, dataOrThrow } from "./errors";
import { operationalMetrics, readTracking, type Client, type SiteContext } from "./workspace";

export const materialNames = {
  steel: "Steel", cement: "Cement", "fine-aggregate": "Fine Aggregate", "coarse-aggregate": "Coarse Aggregate",
} as const;
export type MaterialMetric = keyof typeof materialNames;
export function isMaterialMetric(metric: string): metric is MaterialMetric { return Object.hasOwn(materialNames, metric); }

export async function recordingScope(client: Client, context: SiteContext, metric: string | null) {
  return recordingScopeFromTracking(await readTracking(client, context), metric);
}

export function recordingScopeFromTracking({ db, items, access }: Awaited<ReturnType<typeof readTracking>>, metric: string | null) {
  const projectId = access.site.id;
  const item = items.find(item => item.id === metric);
  const workItems = metric === "work-log" ? visibleWorkItems(db, projectId, access.viewIds) : [];
  if (!metric || !item && !workItems.length) throw new ApiError(403, "This register is unavailable for this site.");
  const definition = metric.startsWith("custom:") ? db.customTrackingDefinitions.find(row => row.id === metric.slice(7)) : undefined;
  if (definition?.metricRole === "register") {
    throw new ApiError(403, "This tracking area is unavailable for recording.");
  }
  if (!definition && metric !== "attendance" && !operationalMetrics.has(metric)) {
    throw new ApiError(404, "This mobile recording action is unavailable.");
  }
  return {
    db, access, metric, item, definition, workItems, label: item?.label ?? "Work Sheet",
    config: definition ? undefined : defaultMetricConfiguration(db, projectId, metric as DefaultMetricId),
  };
}
export type RecordingScope = Awaited<ReturnType<typeof recordingScope>>;
export type Stored = (
  | { kind: "versioned"; row: VersionedTrackingEntry }
  | { kind: "custom"; row: CustomTrackingEntry }
  | { kind: "material"; row: MaterialTransaction }
  | { kind: "account"; row: AccountEntry }
  | { kind: "issue"; row: SiteIssue }
  | { kind: "store"; row: StoreUsage }
  | { kind: "labour"; row: LabourAttendance }
  | { kind: "attendance"; row: RecordFor<"attendance"> }
) & { revision?: string };
export type Legacy = Exclude<Stored, { kind: "versioned" } | { kind: "custom" }>;
export type RecordFilter = { id: string } | { day: string } | undefined;

function legacyRow<K extends Legacy["kind"], Row extends Extract<Legacy, { kind: K }>["row"]>(
  kind: K, row: Row, metadata: { updated_at: string; tracking_definition?: unknown; tracking_values?: unknown },
) {
  return { kind, revision: metadata.updated_at, row: { ...row, ...trackingValuesFromRow(metadata) } } as Extract<Legacy, { kind: K }>;
}

export async function storedWorkItems(client: Client, context: SiteContext, definitions: readonly string[], filter?: RecordFilter) {
  if (!definitions.length) return [];
  const conditions = filter ? "day" in filter ? { record_date: filter.day } : { id: filter.id } : {};
  const { data } = await readAllRows((from, to) => client.from("custom_tracking_entries").select("*", { count: "exact" })
    .match({ project_id: context.site.id, organization_id: context.companyId, ...conditions })
    .in("definition_id", definitions).is("archived_at", null).order("id").range(from, to));
  return data.map(row => ({ kind: "custom" as const, revision: row.updated_at, row: customEntryFromRow(row) }))
    .filter(entry => entry.row.values?.[WORK_REMOVED] !== "Yes");
}

export async function storedRecords(client: Client, context: SiteContext, metric: string, filter?: RecordFilter): Promise<Stored[]> {
  if (metric.startsWith("custom:")) return storedWorkItems(client, context, [metric.slice(7)], filter);
  const site = context.site;
  const scope = { project_id: site.id, organization_id: context.companyId };
  const conditions = filter ? "day" in filter ? { record_date: filter.day } : { id: filter.id } : {};
  const matches = { ...scope, ...conditions };

  const versioned = readAllRows((from, to) => {
    let query = client.from("default_tracking_entries").select("*", { count: "exact" }).match(matches).eq("metric_id", metric);
    if (metric === "accounts") query = query.eq("field_values->>type", "Expense");
    if (metric === "stores") query = query.in("field_values->>used", ["Yes", "No"]).not("field_values->>storeItemId", "is", null);
    return query.order("id").range(from, to);
  });
  async function legacy(): Promise<Legacy[]> {
    if (isMaterialMetric(metric)) {
      const { data } = await readAllRows((from, to) => client.from("material_transactions").select("*", { count: "exact" })
        .match(matches).eq("material", metric.replaceAll("-", "_") as Database["public"]["Enums"]["material_kind"]).order("id").range(from, to));
      return data.map(row => legacyRow("material", materialFromRow(row), row));
    }
    if (metric === "accounts") {
      const { data } = await readAllRows((from, to) => client.from("account_entries").select("*", { count: "exact" })
        .match(matches).eq("entry_type", "expense").order("id").range(from, to));
      return data.map(row => legacyRow("account", accountFromRow(row), row));
    }
    if (metric === "issues") {
      const { data } = await readAllRows((from, to) => client.from("site_issues").select("*", { count: "exact" })
        .match(matches).order("id").range(from, to));
      return data.map(row => legacyRow("issue", issueFromRow(row), row));
    }
    if (metric === "stores") {
      const { data } = await readAllRows((from, to) => client.from("store_usage").select("*", { count: "exact" })
        .match(matches).order("id").range(from, to));
      return data.map(row => legacyRow("store", storeUsageFromRow(row), row));
    }
    if (metric === "labour") {
      const { data } = await readAllRows((from, to) => client.from("labour_attendance").select("*", { count: "exact" })
        .match(matches).order("id").range(from, to));
      return data.map(row => legacyRow("labour", labourFromRow(row), row));
    }
    if (metric === "attendance") {
      const { data } = await readAllRows((from, to) => client.from("technical_attendance").select("*", { count: "exact" })
        .match(matches).order("id").range(from, to));
      return data.map(row => legacyRow("attendance", attendanceFromRow(row), row));
    }
    return [];
  }
  const [entries, old] = await Promise.all([versioned, legacy()]);
  return [...entries.data.map(row => ({ kind: "versioned" as const, revision: row.updated_at, row: versionedEntryFromRow(row) })), ...old];
}

export async function newStoredKind(client: Client, context: SiteContext, scope: RecordingScope): Promise<Stored["kind"]> {
  const { metric, definition, config } = scope;
  if (definition) return "custom";
  // These specialized website forms always use their operational tables.
  if (metric === "accounts") return "account";
  if (metric === "issues") return "issue";
  if (metric === "stores") return "store";
  if (metric === "daily-work-notes" || metric === "work-log" || metric === "attendance") return "versioned";
  const hasVersioned = dataOrThrow(await client.from("default_tracking_entries").select("id")
    .eq("project_id", context.site.id).eq("organization_id", context.companyId).eq("metric_id", metric).limit(1).maybeSingle());
  if (flexibleTemplate(config!) || hasVersioned) return "versioned";
  return metric === "labour" ? "labour" : "material";
}

export function defaultSnapshot(scope: RecordingScope, record?: Stored) {
  return record?.kind === "versioned" ? record.row.definition : recordDefinition(record?.row ?? {}, scope.config!);
}

export function workDefinition(definition?: CustomTrackingDefinition) {
  return !!definition && isWorkItem(definition);
}

export function customFields(definition: CustomTrackingDefinition, record?: Stored) {
  const snapshot = record?.kind === "custom" ? record.row.definition ?? definition : definition;
  return metricParameters(snapshot);
}
