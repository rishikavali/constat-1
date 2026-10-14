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
export function trackingValuesFromRow(row: { tracking_values?: unknown }) {
  const value = row.tracking_values;
  return value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length
    ? { trackingValues: value as TrackingValues }
    : {};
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
  return (
    settings.defaultMetricOverrides?.find((row) => row.id === id) ?? {
      id,
      name: item.label,
      description: catalog[id].description,
      group: item.group,
      parameters: coreParameters(id),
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
  return override && override.name !== original
    ? override.name
    : (fallback ?? override?.name ?? original);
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
  if (collection === "transactions")
    return materialMetricIds[String(record.material)];
  if (collection === "employees")
    return record.employeeType === "Non-Technical"
      ? "non-technical-employees"
      : "employees";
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
  return (
    db[catalog[id].collection as Collection] as Array<{
      id: string;
      projectId?: string;
      createdAt: string;
      trackingValues?: TrackingValues;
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
    const id = config.id as DefaultMetricId;
    for (const core of coreParameters(id)) {
      const p = config.parameters.find((row) => row.id === core.id);
      if (
        !p ||
        p.dataType !== core.dataType ||
        p.unit !== core.unit ||
        p.required !== core.required ||
        p.showOnDashboard
      )
        throw new Error(
          `${core.name} must keep its existing type, unit and validation rules.`,
        );
    }
    if (defaultExtraParameters(config).length > 20)
      throw new Error("Add up to 20 additional parameters per metric.");
    const previous = defaultMetricConfiguration(db, projectId, id);
    for (const p of defaultExtraParameters(previous)) {
      const replacement = config.parameters.find((row) => row.id === p.id);
      if (
        recordedDefaultParameter(db, projectId, id, p.id) &&
        (!replacement ||
          replacement.dataType !== p.dataType ||
          replacement.unit !== p.unit)
      )
        throw new Error(
          "Recorded parameters must keep their type and unit. Add a new parameter instead.",
        );
    }
  }
  // Dropping an override with recorded values would orphan their definitions.
  for (const previous of siteTrackingWorkspace(db, projectId)
    .defaultMetricOverrides ?? []) {
    if (
      !(next.defaultMetricOverrides ?? []).some(
        (row) => row.id === previous.id,
      ) &&
      defaultExtraParameters(previous).some((p) =>
        recordedDefaultParameter(
          db,
          projectId,
          previous.id as DefaultMetricId,
          p.id,
        ),
      )
    )
      throw new Error(
        "Keep the configuration for additional fields with recorded data.",
      );
  }
}
export function validateDefaultValues(
  config: DefaultMetricOverride,
  values: TrackingValues,
  isNew: boolean,
) {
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
  const settings = siteTrackingWorkspace(db, projectId);
  return (settings.defaultMetricOverrides ?? [])
    .filter(
      (config) =>
        !settings.hiddenItems.includes(config.id) &&
        !(settings.hiddenGroups ?? []).includes(config.group) &&
        !(settings.deletedItems ?? []).includes(config.id),
    )
    .flatMap((config) =>
      defaultExtraParameters(config)
        .filter((p) => p.dataType === "number" && p.showOnDashboard)
        .map((p) => {
          const values = defaultMetricRecords(
            db,
            projectId,
            config.id as DefaultMetricId,
          )
            .filter((row) => {
              const date =
                "date" in row
                  ? String(row.date)
                  : new Date(row.createdAt).toLocaleDateString("en-CA", {
                      timeZone: "Asia/Kolkata",
                    });
              return date >= from && date <= to;
            })
            .map((row) => row.trackingValues?.[p.id])
            .filter((v): v is string => !!v?.trim());
          return {
            key: `default:${config.id}:${p.id}`,
            label: `${config.name} · ${p.name}`,
            unit: p.unit,
            count: values.length,
            total: values.reduce((sum, v) => sum + Number(v), 0),
          };
        }),
    );
}
