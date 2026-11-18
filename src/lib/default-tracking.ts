import { versionedNumericSummaries } from "./versioned-tracking";
import catalog from "./default-tracking-catalog.json";
import type { Collection, Database } from "./models";
import {
  validateCustomTrackingValue,
  type TrackingParameter,
} from "./custom-tracking";
import {
  configuredDefaultItems,
  siteTrackingWorkspace,
  type DefaultMetricOverride,
  type TrackingWorkspace,
} from "./tracking-workspace";

export const defaultTrackingCatalog = catalog;
export type DefaultMetricId = keyof typeof catalog;
export type TrackingValues = Record<string, string>;
export const originalWorkflowAdditionalFieldLimit = 20;
export function trackingValuesFromRow(row: { tracking_values?: unknown; tracking_definition?: unknown }) {
  const value = row.tracking_values;
  const snapshot = row.tracking_definition ? {trackingDefinition:row.tracking_definition} : {};
  return value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length
    ? { ...snapshot, trackingValues: value as TrackingValues }
    : snapshot;
}
export function coreParameters(id: DefaultMetricId): TrackingParameter[] {
  return catalog[id].parameters as TrackingParameter[];
}
export function defaultMetricConfiguration(
  db: Database,
  projectId: string,
  id: DefaultMetricId,
): DefaultMetricOverride {
  const settings = siteTrackingWorkspace(db, projectId);
  const item = configuredDefaultItems(settings).find((row) => row.id === id)!;
  const saved = settings.defaultMetricOverrides?.find((row) => row.id === id);
  return (
    (saved && id === "issues" && saved.name === "Reports / Issues"
      ? { ...saved, name: "Site issues" }
      : saved) ?? {
      id,
      name: item.label,
      description: catalog[id].description,
      group: item.group,
      parameters: coreParameters(id),
      version: Math.max(1,...(settings.defaultMetricVersions??[]).filter(v=>v.id===id).map(v=>v.version??1)),
    }
  );
}
export function defaultMetricLabel(
  db: Database,
  projectId: string,
  id: DefaultMetricId,
  fallback?: string,
) {
  const override = siteTrackingWorkspace(
    db,
    projectId,
  ).defaultMetricOverrides?.find((row) => row.id === id);
  const original = configuredDefaultItems({
    ...siteTrackingWorkspace(db, projectId),
    defaultMetricOverrides: [],
  }).find((row) => row.id === id)!.label;
  const savedName = override?.name === "Reports / Issues" && id === "issues"
    ? "Site issues" : override?.name;
  return override && savedName !== original
    ? savedName!
    : (fallback ?? savedName ?? original);
}
export const materialMetricIds: Record<string, DefaultMetricId> = {
  Steel: "steel",
  Cement: "cement",
  "Fine Aggregate": "fine-aggregate",
  "Coarse Aggregate": "coarse-aggregate",
};
export function defaultMetricForRecord(
  collection: Collection,
  record: Record<string, unknown>,
): DefaultMetricId | undefined {
  if (collection === "defaultTrackingEntries") return undefined;
  if (collection === "transactions")
    return materialMetricIds[String(record.material)];
  if (collection === "employees")
    return record.employeeType === "Non-Technical"
      ? "non-technical-employees"
      : "employees";
  if (collection === "workLogs") return "work";
  if (collection === "accounts" && record.type !== "Expense") return undefined;
  return (Object.keys(catalog) as DefaultMetricId[]).find(
    (id) => catalog[id].collection === collection,
  );
}
export function defaultMetricRecords(
  db: Database,
  projectId: string,
  id: DefaultMetricId,
) {
  if (id === "work-log" || id === "daily-work-notes" || id === "daily-machinery-usage")
    return db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === id)
      .map(row => ({ id: row.id, projectId: row.projectId, createdAt: row.createdAt, trackingValues: row.values, trackingDefinition: row.definition }));
  return (
    db[catalog[id].collection as Collection] as Array<{
      id: string;
      projectId?: string;
      createdAt: string;
      trackingValues?: TrackingValues;
      trackingDefinition?: unknown;
    }>
  ).filter(
    (row) =>
      row.projectId === projectId &&
      defaultMetricForRecord(catalog[id].collection as Collection, row) === id,
  );
}
export function recordedDefaultParameter(
  db: Database,
  projectId: string,
  id: DefaultMetricId,
  parameterId: string,
) {
  return defaultMetricRecords(db, projectId, id).some(
    (row) => !!row.trackingValues?.[parameterId]?.trim(),
  );
}
export function defaultExtraParameters(config: DefaultMetricOverride) {
  const ids = new Set(
    coreParameters(config.id as DefaultMetricId).map((p) => p.id),
  );
  return config.parameters.filter((p) => !ids.has(p.id));
}
export function validateDefaultConfiguration(
  db: Database,
  projectId: string,
  next: TrackingWorkspace,
) {
  for (const config of next.defaultMetricOverrides ?? []) {
    if (config.parameters.length < 1 || config.parameters.length > 50)
      throw new Error("Use between 1 and 50 fields per metric.");
  }

}
export function validateDefaultValues(
  config: DefaultMetricOverride,
  values: TrackingValues,
  isNew: boolean,
) {
  if (Object.keys(values).length > originalWorkflowAdditionalFieldLimit)
    throw new Error(
      "The original workflow supports up to 20 additional fields. Use the configurable entry form for this template.",
    );
  const parameters = defaultExtraParameters(config);
  if (
    Object.keys(values).some(
      (id) => values[id].trim() && !parameters.some((p) => p.id === id),
    )
  )
    throw new Error("This record contains an unknown additional parameter.");
  for (const p of parameters) {
    const value = values[p.id]?.trim() ?? "";
    if (!value && isNew && p.required)
      throw new Error(`${p.name} is required for new entries.`);
    if (value) validateCustomTrackingValue(p, value);
  }
}
export function lockedDefaultReason(id: DefaultMetricId, key: string) {
  if (
    key === "quantity" &&
    [
      "steel",
      "cement",
      "fine-aggregate",
      "coarse-aggregate",
      "stores",
    ].includes(id)
  )
    return "Quantity and its unit are needed to calculate stock.";
  if (key === "count")
    return "Headcount must remain a whole number, including a genuine zero.";
  if (key === "amount")
    return "Amount must remain in rupees to preserve expense totals.";
  if (key.endsWith("Id"))
    return "This field links existing site records; its relationship must stay fixed.";
  if (key === "date")
    return "Date is needed for daily records and date-range totals.";
  if (key === "employeeType")
    return "Employee type keeps technical and non-technical lists and attendance separate.";
  if (["type", "status", "used"].includes(key))
    return "The existing choices drive this workflow and must stay fixed.";
  return "This existing field keeps its type, unit and validation rules so historical records and workflows remain valid.";
}
export function defaultMetricSummaries(
  db: Database,
  projectId: string,
  from: string,
  to: string,
) {
  return versionedNumericSummaries(db,projectId,from,to);
}
