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
import { historyRows, type HistoryWindow, type RowQuery } from "./history";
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
) & { revision?: string; storedAt?: string };
export type Legacy = Exclude<Stored, { kind: "versioned" } | { kind: "custom" }>;
export type RecordFilter = { id: string } | { day: string } | { history: HistoryWindow } | undefined;

function conditions(filter: RecordFilter) {
  if (filter && "day" in filter) return { record_date: filter.day };
  if (filter && "id" in filter) return { id: filter.id };
  return {};
}

function readRecords<Row extends { id: string }>(
  filter: RecordFilter, query: () => RowQuery<Row> & {
    order(column: "id"): { range(from: number, to: number): ReturnType<Parameters<typeof readAllRows<Row>>[0]> };
  },
) {
  return filter && "history" in filter ? historyRows(query(), filter.history)
    : readAllRows((from, to) => query().order("id").range(from, to)).then(result => result.data);
}

function legacyRow<K extends Legacy["kind"], Row extends Extract<Legacy, { kind: K }>["row"]>(
  kind: K, row: Row, metadata: { created_at: string; updated_at: string; tracking_definition?: unknown; tracking_values?: unknown },
) {
  return { kind, revision: metadata.updated_at, storedAt: metadata.created_at, row: { ...row, ...trackingValuesFromRow(metadata) } } as Extract<Legacy, { kind: K }>;
}

export async function storedWorkItems(client: Client, context: SiteContext, definitions: readonly string[], filter?: RecordFilter) {
  if (!definitions.length) return [];
  const history = filter && "history" in filter;
  const data = await readRecords(filter, () => {
    const query = client.from("custom_tracking_entries").select("*", history ? undefined : { count: "exact" })
      .match({ project_id: context.site.id, organization_id: context.companyId, ...conditions(filter) })
      .in("definition_id", definitions).is("archived_at", null);
    // Exclude removed Work Sheet rows before applying a history page limit.
    return history ? query.or(`parameter_values->>${WORK_REMOVED}.is.null,parameter_values->>${WORK_REMOVED}.neq.Yes`) : query;
  });
  return data.map(row => ({ kind: "custom" as const, revision: row.updated_at, storedAt: row.created_at, row: customEntryFromRow(row) }))
    .filter(entry => entry.row.values?.[WORK_REMOVED] !== "Yes");
}

export async function storedRecords(client: Client, context: SiteContext, metric: string, filter?: RecordFilter): Promise<Stored[]> {
  if (metric.startsWith("custom:")) return storedWorkItems(client, context, [metric.slice(7)], filter);
  const site = context.site;
  const scope = { project_id: site.id, organization_id: context.companyId };
  const matches = { ...scope, ...conditions(filter) };
  const count = filter && "history" in filter ? undefined : { count: "exact" as const };

  const versioned = readRecords(filter, () => {
    let query = client.from("default_tracking_entries").select("*", count).match(matches).eq("metric_id", metric);
    if (metric === "accounts") query = query.eq("field_values->>type", "Expense");
    if (metric === "stores") query = query.in("field_values->>used", ["Yes", "No"]).not("field_values->>storeItemId", "is", null);
    return query;
  });
  async function legacy(): Promise<Legacy[]> {
    if (isMaterialMetric(metric)) {
      const data = await readRecords(filter, () => client.from("material_transactions").select("*", count)
        .match(matches).eq("material", metric.replaceAll("-", "_") as Database["public"]["Enums"]["material_kind"]));
      return data.map(row => legacyRow("material", materialFromRow(row), row));
    }
    if (metric === "accounts") {
      const data = await readRecords(filter, () => client.from("account_entries").select("*", count)
        .match(matches).eq("entry_type", "expense"));
      return data.map(row => legacyRow("account", accountFromRow(row), row));
    }
    if (metric === "issues") {
      const data = await readRecords(filter, () => client.from("site_issues").select("*", count)
        .match(matches));
      return data.map(row => legacyRow("issue", issueFromRow(row), row));
    }
    if (metric === "stores") {
      const data = await readRecords(filter, () => client.from("store_usage").select("*", count)
        .match(matches));
      return data.map(row => legacyRow("store", storeUsageFromRow(row), row));
    }
    if (metric === "labour") {
      const data = await readRecords(filter, () => client.from("labour_attendance").select("*", count)
        .match(matches));
      return data.map(row => legacyRow("labour", labourFromRow(row), row));
    }
    if (metric === "attendance") {
      const data = await readRecords(filter, () => client.from("technical_attendance").select("*", count)
        .match(matches));
      return data.map(row => legacyRow("attendance", attendanceFromRow(row), row));
    }
    return [];
  }
  const [entries, old] = await Promise.all([versioned, legacy()]);
  return [...entries.map(row => ({ kind: "versioned" as const, revision: row.updated_at, storedAt: row.created_at, row: versionedEntryFromRow(row) })), ...old];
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
