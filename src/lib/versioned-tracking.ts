import { labourZonesSchema } from "../../shared/labour-zones-schema";
import catalog from "./default-tracking-catalog.json";
import { z } from "zod";
import type { Collection, Database } from "./models";
import { customMaterialStock, type siteMaterials } from "./custom-material";

import { photoSchema, projectBase, daySchema, FieldValidationError } from "./schema-fields";
import {
  defaultMetricOverrideSchema,
  siteTrackingWorkspace,
  trackingItems,
  type DefaultMetricOverride,
} from "./tracking-workspace";
import {
  coreParameters,
  defaultMetricConfiguration,
  defaultMetricForRecord,
  defaultTrackingCatalog,
  originalWorkflowAdditionalFieldLimit,
  type DefaultMetricId,
  type TrackingValues,
} from "./default-tracking";
import {
  numericParameterSummaries,
  validateTrackingField,
} from "./custom-tracking";

export const versionedTrackingEntrySchema = z.object({
  ...projectBase,
  metricId: z.enum(
    Object.keys(catalog) as [DefaultMetricId, ...DefaultMetricId[]],
  ),
  definition: defaultMetricOverrideSchema,
  date: daySchema,
  // A Work Log type is configuration, while values keep their historical snapshot.
  workTypeId: z.string().uuid().optional(),
  workSheetId: z.string().uuid().optional(),
  diaryPhotos: z.array(z.object({
    id: z.string().uuid(),
    path: z.string().max(450000),
    caption: z.string().max(160),
  })).max(8).optional(),
  labourZones: labourZonesSchema.optional(),
  meterPhotos: z.object({ openingPhoto: z.string().min(1).max(1_400_000).optional(),
    closingPhoto: z.string().min(1).max(1_400_000).optional() }).optional(),
  meterUnit: z.string().trim().min(1).max(50).optional(),
  values: z.record(z.string(), z.string().max(450000)),
});
export type VersionedTrackingEntry = z.infer<
  typeof versionedTrackingEntrySchema
>;
export function recordDefinition(
  record: object,
  fallback: DefaultMetricOverride,
) {
  return (
    defaultMetricOverrideSchema.safeParse(
      "trackingDefinition" in record ? record.trackingDefinition : undefined,
    ).data ?? fallback
  );
}
export function flexibleTemplate(config: DefaultMetricOverride) {
  const core = coreParameters(config.id as DefaultMetricId);
  const present = config.parameters.filter((p) =>
    core.some((c) => c.id === p.id),
  );
  return (
    config.parameters.length - present.length >
      originalWorkflowAdditionalFieldLimit ||
    core.length !== present.length ||
    core.some((p, i) => {
      const next = present[i];
      return (
        !next ||
        next.id !== p.id ||
        next.dataType !== p.dataType ||
        next.unit !== p.unit ||
        next.required !== p.required ||
        next.name !== p.name
      );
    })
  );
}
export function trackingConsequences(config: DefaultMetricOverride) {
  const field = (id: string, type: string, unit?: string) =>
    config.parameters.some(
      (p) =>
        p.id === id &&
        p.dataType === type &&
        (unit === undefined || p.unit === unit),
    );
  const id = config.id,
    messages: string[] = [];
  const date = field("date", "date");
  if (
    !date &&
    !["machinery", "employees", "non-technical-employees"].includes(id)
  )
    messages.push(
      "Date-based calculations will use only versions with the original Date field. These entries can still be reviewed by the day they were added.",
    );
  if (
    ["steel", "cement", "fine-aggregate", "coarse-aggregate"].includes(id) &&
    (!field("quantity", "number") || !field("type", "text"))
  )
    messages.push(
      "Stock calculation and insufficient-stock validation are disabled for this version: they need numeric Quantity and a Received/Consumed transaction type.",
    );
  if (
    id === "labour" &&
    flexibleTemplate(config) &&
    field("count", "number", "people")
  )
    messages.push(
      "Workforce summaries require whole, non-negative headcounts in people. Other numbers remain in history and selected numeric totals.",
    );
  if (id === "labour" && !field("count", "number", "people"))
    messages.push(
      "The workforce headcount calculation is disabled for this version: it needs a numeric headcount measured in people.",
    );
  if (
    id === "diesel" &&
    (!field("litres", "number", "L") ||
      !field("costPerLitre", "number", "₹ / L"))
  )
    messages.push(
      "Diesel litres and cost calculations are disabled for this version because their original numeric fields or units have changed.",
    );
  if (
    id === "accounts" &&
    (!field("amount", "number", "₹") || !field("type", "text"))
  )
    messages.push(
      "Rupee expense totals are disabled for this version because the rupee Amount or Expense/Receipt entry type is missing or incompatible.",
    );
  if (
    id === "attendance" &&
    (!field("employeeId", "text") || !field("status", "text") || !date)
  )
    messages.push(
      "Combined employee attendance is disabled for this version: it needs Employee, Present/Absent status and Date. Earlier attendance sheets remain available.",
    );
  if (
    [
      "machinery",
      "employees",
      "non-technical-employees",
      "work",
      "stores",
      "issues",
    ].includes(id) &&
    flexibleTemplate(config)
  )
    messages.push(
      "Linked workflows use only records retaining their original required fields, choices and relationships. Incompatible entries remain available in this metric's history and selected numeric totals.",
    );
  if (flexibleTemplate(config))
    messages.push(
      "Future entries use this version's configurable form. Earlier records keep their original forms and field definitions.",
    );
  return messages;
}
export function usesDailyLabourCount(definition: DefaultMetricOverride) {
  return definition.id === "labour" && definition.parameters.some(p => p.id === "date" && p.dataType === "date" && p.unit === "") &&
    definition.parameters.some(p => p.id === "count" && p.dataType === "number" && p.unit === "people");
}

export function compatibleDailyLabour(entry: Pick<VersionedTrackingEntry, "metricId" | "definition" | "values">) {
  return entry.metricId === "labour" && usesDailyLabourCount(entry.definition) && Boolean(entry.values.count?.trim());
}

export function validateVersionedValues(
  config: DefaultMetricOverride,
  values: TrackingValues,
) {
  if (
    Object.keys(values).some(
      (id) => !config.parameters.some((p) => p.id === id),
    )
  )
    throw new Error("This entry contains an unknown field.");
  if (compatibleDailyLabour({metricId: config.id as DefaultMetricId, definition: config, values})) {
    const count = Number(values.count);
    if (!Number.isInteger(count) || count < 0 || count > 100000) throw new FieldValidationError("count", "Daily labour count must be a whole number from 0 to 100000.");
  }
  if (config.id === "diesel") {
    for (const [id, label, allowZero] of [["litres", "Quantity", false], ["costPerLitre", "Rate", true], ["meterReading", "Meter reading", true]] as const) {
      if (!config.parameters.some(p => p.id === id && p.dataType === "number")) continue;
      const raw = values[id]?.trim();
      if (!raw) continue;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0 || !allowZero && value === 0)
        throw new FieldValidationError(id, `${label} must be ${allowZero ? "0 or greater" : "greater than 0"}.`);
    }
  }
  for (const p of effectiveEntryParameters(config, values)) {
    const value = values[p.id]?.trim() ?? "";
    if (!value && p.required && !(config.id === "diesel" && ["photo", "billPhoto"].includes(p.id)))
      throw new FieldValidationError(p.id, `${p.name} is required.`);
    if (value) {
      if (
        value.length > 2000 &&
        !(
          ["photo", "billPhoto"].includes(p.id) &&
          p.dataType === "text" &&
          photoSchema.safeParse(value).success
        )
      )
        throw new FieldValidationError(p.id, `${p.name} must have at most 2000 characters.`);
      validateTrackingField(p, value);
    }
  }
}
export function advanceDefaultVersions(
  db: Database,
  projectId: string,
  next: ReturnType<typeof siteTrackingWorkspace>,
) {
  const before = siteTrackingWorkspace(db, projectId),
    history = [...(before.defaultMetricVersions ?? [])];
  for (const item of trackingItems.filter((i) => !("retired" in i))) {
    const old = defaultMetricConfiguration(
      db,
      projectId,
      item.id as DefaultMetricId,
    );
    if (!history.some((v) => v.id === item.id))
      history.push({ ...old, version: 1 });
    const current = next.defaultMetricOverrides?.find(
      (v) => v.id === item.id,
    ) ?? {
      ...old,
      name: item.label,
      group: item.group,
      description:
        defaultTrackingCatalog[item.id as DefaultMetricId].description,
      parameters: coreParameters(item.id as DefaultMetricId),
    };
    const previous = { ...old },
      updated = { ...current };
    delete previous.version;
    delete updated.version;
    const changed = JSON.stringify(previous) !== JSON.stringify(updated);
    const version = changed
      ? Math.max(
          ...history.filter((v) => v.id === item.id).map((v) => v.version ?? 1),
        ) + 1
      : (old.version ?? 1);
    if (changed) history.push({ ...current, version });
    if (next.defaultMetricOverrides?.some((v) => v.id === item.id))
      next = {
        ...next,
        defaultMetricOverrides: next.defaultMetricOverrides.map((v) =>
          v.id === item.id ? { ...v, version } : v,
        ),
      };
  }
  return { ...next, defaultMetricVersions: history };
}
export function legacyMetricRecords(
  db: Database,
  site: string,
  id: DefaultMetricId,
) {
  return (
    db[defaultTrackingCatalog[id].collection as Collection] as Array<{
      id: string;
      projectId?: string;
      trackingDefinition?: unknown;
      versionedEntryId?: string;
      createdAt: string;
    }>
  ).filter(
    (r) =>
      r.projectId === site &&
      !r.versionedEntryId &&
      defaultMetricForRecord(
        defaultTrackingCatalog[id].collection as Collection,
        r,
      ) === id,
  );
}
export function legacyFieldValues(
  row: Record<string, unknown>,
  config: DefaultMetricOverride,
): TrackingValues {
  return Object.fromEntries(
    config.parameters.map((p) => [
      p.id,
      String(
        (row.trackingValues as TrackingValues | undefined)?.[p.id] ??
          row[p.id] ??
          "",
      ),
    ]),
  );
}
// Projections are read-only inputs to the existing calculations; JSONB is the source of truth.
// Only compatible fields feed the original calculations; unrelated editable fields do not disable them.
export function projectVersionedEntries(
  db: Database,
  options: { retainAttendanceWithoutRoster?: boolean } = {},
): Database {
  const next = { ...db };
  for (const entry of db.defaultTrackingEntries ?? []) {
    const id = entry.metricId,
      collection = defaultTrackingCatalog[id].collection as Collection;
    const needed: Record<string, string[]> = {
      machinery: ["name", "type", "status"],
      employees: ["name", "designation", "status"],
      "non-technical-employees": ["name", "designation", "status"],
      diesel: ["date", "litres", "costPerLitre"],
      attendance: ["date", "employeeId", "status"],
      labour: ["date", "count"],
      steel: ["quantity", "type"],
      cement: ["quantity", "type"],
      "fine-aggregate": ["quantity", "type"],
      "coarse-aggregate": ["quantity", "type"],
      accounts: ["date", "amount", "type"],
      work: ["date", "activityId", "status"],
      stores: ["date", "storeItemId", "used"],
      issues: ["date", "title", "severity", "status"],
    };
    // These records have dedicated list and form workflows. They must not be
    // projected into the earlier Daily Work table or its calculations.
    if (!needed[id]) continue;
    if (
      !needed[id].every((key) => {
        const core = coreParameters(id).find((p) => p.id === key)!;
        const p = entry.definition.parameters.find((p) => p.id === key);
        return (
          p &&
          p.dataType === core.dataType &&
          p.unit === core.unit &&
          entry.values[key]?.trim()
        );
      })
    )
      continue;
    const values: Record<string, unknown> = {};
    for (const p of entry.definition.parameters) {
      const v = entry.values[p.id] ?? "";
      values[p.id] = p.dataType === "number" ? (v ? Number(v) : null) : v;
    }
    if (
      id === "labour" &&
      (!Number.isInteger(values.count) || Number(values.count) < 0)
    )
      continue;
    if (
      ["steel", "cement", "fine-aggregate", "coarse-aggregate"].includes(id) &&
      (!["Received", "Consumed"].includes(String(values.type)) ||
        Number(values.quantity) <= 0)
    )
      continue;
    if (
      id === "attendance" &&
      !["Present", "Absent"].includes(String(values.status))
    )
      continue;
    if (
      id === "diesel" &&
      (Number(values.litres) <= 0 || Number(values.costPerLitre) < 0)
    )
      continue;
    Object.assign(values, {
      id: entry.id,
      projectId: entry.projectId,
      createdAt: entry.createdAt,
      entryCreatedAt: entry.entryCreatedAt,
      updatedAt: entry.updatedAt,
      trackingDefinition: entry.definition,
      versionedEntryId: entry.id,
    });
    if (
      collection === "transactions" &&
      !entry.definition.parameters.some(
        (p) => p.id === "date" && p.dataType === "date",
      )
    )
      values.date = entry.date;
    if (collection === "transactions")
      values.material = (
        {
          steel: "Steel",
          cement: "Cement",
          "fine-aggregate": "Fine Aggregate",
          "coarse-aggregate": "Coarse Aggregate",
        } as Record<string, string>
      )[id];
    if (collection === "employees")
      values.employeeType = id === "employees" ? "Technical" : "Non-Technical";
    if (collection === "accounts") {
      if (!["Expense", "Receipt"].includes(String(values.type))) continue;
      values.entryNumber = `CONFIG-${entry.id}`;
    }
    if (collection === "storeUsage" || collection === "workLogs") {
      const quantity = entry.definition.parameters.find(
          (p) => p.id === "quantity",
        ),
        original = coreParameters(id).find((p) => p.id === "quantity")!;
      if (
        !quantity ||
        quantity.dataType !== "number" ||
        quantity.unit !== original.unit
      )
        values.quantity = null;
      values.quantity ??= null;
    }
    if (
      id === "issues" &&
      (!["Low", "Medium", "High", "Critical"].includes(
        String(values.severity),
      ) ||
        !["Open", "In Progress", "Resolved"].includes(String(values.status)))
    )
      continue;
    const rows = next[collection] as Array<{ id: string }>;
    if (!rows.some((r) => r.id === entry.id))
      next[collection] = [...rows, values] as never;
  }
  if (!options.retainAttendanceWithoutRoster)
    next.attendance = next.attendance.filter(
      (row) =>
        !row.versionedEntryId ||
        next.employees.some(
          (employee) =>
            employee.id === row.employeeId &&
            employee.projectId === row.projectId,
        ),
    );
  return next;
}
export function versionedNumericSummaries(
  db: Database,
  site: string,
  from: string,
  to: string,
) {
  const settings = siteTrackingWorkspace(db, site);
  const summaries: Array<{
    key: string;
    label: string;
    unit: string;
    count: number;
    total: number;
  }> = [];
  for (const item of trackingItems.filter((i) => !("retired" in i))) {
    const id = item.id as DefaultMetricId,
      current = defaultMetricConfiguration(db, site, id);
    if (
      settings.hiddenItems.includes(id) ||
      (settings.hiddenGroups ?? []).includes(current.group) ||
      (settings.deletedItems ?? []).includes(id)
    )
      continue;
    const records = [
      ...legacyMetricRecords(db, site, id).map((r) => ({
        definition: recordDefinition(r, current),
        values: legacyFieldValues(
          r as Record<string, unknown>,
          recordDefinition(r, current),
        ),
        date:
          "date" in r
            ? String(r.date)
            : new Date(r.createdAt).toLocaleDateString("en-CA", {
                timeZone: "Asia/Kolkata",
              }),
      })),
      ...(db.defaultTrackingEntries ?? []).filter(
        (r) => r.projectId === site && r.metricId === id,
      ),
    ];
    summaries.push(
      ...numericParameterSummaries(
        current.parameters,
        records
          .filter((r) => (!from || r.date >= from) && (!to || r.date <= to))
          .map((r) => ({
            parameters: r.definition.parameters,
            values: r.values,
          })),
      ).map((row) => ({
        key: `default:${id}:${row.key}`,
        label: `${current.name} · ${row.name}`,
        unit: row.unit,
        count: row.count,
        total: row.total,
      })),
    );
  }
  return summaries;
}

export function validateVersionedStock(
  db: Database,
  entry: VersionedTrackingEntry,
) {
  if (
    !["steel", "cement", "fine-aggregate", "coarse-aggregate"].includes(
      entry.metricId,
    )
  )
    return;
  const p = entry.definition.parameters.find(
    (p) => p.id === "quantity" && p.dataType === "number",
  );
  if (
    !p ||
    !entry.definition.parameters.some(
      (p) => p.id === "type" && p.dataType === "text",
    ) ||
    !entry.values.quantity?.trim()
  )
    return;
  const quantity = Number(entry.values.quantity),
    type = entry.values.type;
  if (quantity <= 0)
    throw new FieldValidationError("quantity",
      "Quantity must be positive when stock calculation is enabled.",
    );
  if (!["Received", "Consumed"].includes(type))
    throw new FieldValidationError("type", "Choose Received or Consumed for stock calculation.");
  let balance = 0;
  const originalUnit = coreParameters(entry.metricId).find(
    (p) => p.id === "quantity",
  )!.unit;
  if (p.unit === originalUnit)
    for (const row of legacyMetricRecords(
      db,
      entry.projectId,
      entry.metricId,
    )) {
      const values = row as unknown as { type: string; quantity: number };
      balance += (values.type === "Received" ? 1 : -1) * values.quantity;
    }
  for (const row of db.defaultTrackingEntries) {
    if (
      row.id === entry.id ||
      row.projectId !== entry.projectId ||
      row.metricId !== entry.metricId
    )
      continue;
    const field = row.definition.parameters.find(
      (q) =>
        q.id === "quantity" && q.dataType === "number" && q.unit === p.unit,
    );
    if (
      field && row.definition.parameters.some(p => p.id === "type" && p.dataType === "text") &&
      row.values.quantity?.trim() &&
      ["Received", "Consumed"].includes(row.values.type)
    )
      balance +=
        (row.values.type === "Received" ? 1 : -1) * Number(row.values.quantity);
  }
  if (balance + (type === "Received" ? quantity : -quantity) < -1e-6)
    throw new FieldValidationError("quantity",
      `Insufficient stock in ${p.unit}. Incompatible units are kept separate.`,
    );
}

export function effectiveEntryParameters(
  config: DefaultMetricOverride,
  values: TrackingValues,
) {
  const material = [
    "steel",
    "cement",
    "fine-aggregate",
    "coarse-aggregate",
  ].includes(config.id);
  return material &&
    values.type === "Consumed" &&
    config.parameters.some((p) => p.id === "type" && p.dataType === "text")
    ? config.parameters.filter(
        (p) => !["supplier", "reference", "vehicle"].includes(p.id),
      )
    : config.parameters;
}
export function versionedEntryPayload(
  config: DefaultMetricOverride,
  values: TrackingValues,
  isNew: boolean,
) {
  if (!isNew) return values;
  const active = effectiveEntryParameters(config, values);
  return Object.fromEntries(
    Object.entries(values).filter(([id]) => active.some((p) => p.id === id)),
  );
}

export function hasVersionedDependencies(
  db: Database,
  site: string,
  id: DefaultMetricId,
) {
  const parents: Partial<Record<DefaultMetricId, string[]>> = {
    diesel: ["machinery"],
    attendance: ["employees", "non-technical-employees"],
  };
  return db.defaultTrackingEntries.some(
    (entry) =>
      entry.projectId === site && parents[id]?.includes(entry.metricId),
  );
}

export function usesVersionedTracking(db: Database, site: string, id: DefaultMetricId) {
  return flexibleTemplate(defaultMetricConfiguration(db, site, id)) ||
    db.defaultTrackingEntries.some(entry => entry.projectId === site && entry.metricId === id) ||
    hasVersionedDependencies(db, site, id);
}

export function recordedMaterialStock(
  db: Database,
  site: string,
  id: DefaultMetricId,
  through = "",
) {
  if (!["steel", "cement", "fine-aggregate", "coarse-aggregate"].includes(id))
    return [];
  const groups = new Map<
    string,
    { unit: string; received: number; consumed: number; count: number }
  >();
  const add = (unit: string, type: string, quantity: number) => {
    if (!["Received", "Consumed"].includes(type) || !Number.isFinite(quantity) || quantity < 0) return;
    const group = groups.get(unit) ?? {
      unit,
      received: 0,
      consumed: 0,
      count: 0,
    };
    group[type === "Received" ? "received" : "consumed"] += quantity;
    group.count++;
    groups.set(unit, group);
  };
  for (const row of legacyMetricRecords(db, site, id)) {
    if ("quantity" in row && "type" in row && "date" in row && typeof row.quantity === "number" &&
        typeof row.type === "string" && (!through || String(row.date) <= through)) {
      const saved = recordDefinition(row, defaultMetricConfiguration(db, site, id));
      const unit = row.trackingDefinition
        ? saved.parameters.find(p => p.id === "quantity" && p.dataType === "number")?.unit
        : coreParameters(id).find(p => p.id === "quantity")?.unit;
      if (unit !== undefined) add(unit, row.type, row.quantity);
    }
  }
  for (const entry of db.defaultTrackingEntries.filter(
    (e) => e.projectId === site && e.metricId === id && (!through || e.date <= through),
  )) {
    const p = entry.definition.parameters.find(
      (p) => p.id === "quantity" && p.dataType === "number",
    );
    if (p && entry.definition.parameters.some(field => field.id === "type" && field.dataType === "text") && entry.values.quantity?.trim())
      add(p.unit, entry.values.type, Number(entry.values.quantity));
  }
  return [...groups.values()].map((group) => ({
    ...group,
    available: group.received - group.consumed,
  }));
}
export function hasRecordedDate(row: object) {
  if (!("versionedEntryId" in row) || !row.versionedEntryId) return true;
  return (
    "trackingDefinition" in row &&
    defaultMetricOverrideSchema
      .safeParse(row.trackingDefinition)
      .data?.parameters.some(
        (p) => p.id === "date" && p.dataType === "date",
      ) === true
  );
}

export function configuredMaterialInventory(db: Database, site: string) {
  return (
    ["Steel", "Cement", "Coarse Aggregate", "Fine Aggregate"] as const
  ).flatMap((material) => {
    const id = (
        {
          Steel: "steel",
          Cement: "cement",
          "Coarse Aggregate": "coarse-aggregate",
          "Fine Aggregate": "fine-aggregate",
        } as const
      )[material],
      config = defaultMetricConfiguration(db, site, id),
      quantity = config.parameters.find(
        (p) => p.id === "quantity" && p.dataType === "number",
      );
    if (
      !quantity ||
      !config.parameters.some((p) => p.id === "type" && p.dataType === "text")
    )
      return [];
    const rows = recordedMaterialStock(db, site, id);
    return (
      rows.length
        ? rows
        : [
            {
              unit: quantity.unit,
              received: 0,
              consumed: 0,
              available: 0,
              count: 0,
            },
          ]
    ).map((row) => ({ ...row, material }));
  });
}

export function siteMaterialInventory(db: Database, site: string, materials: ReturnType<typeof siteMaterials>) {
  return materials.flatMap(({ item, definition, legacyId, unit }) => {
    const rows = definition ? customMaterialStock(db.customTrackingEntries, definition)
      : recordedMaterialStock(db, site, legacyId);
    return (rows.length ? rows : [{ unit, received: 0, consumed: 0, available: 0, count: 0 }])
      .map(row => ({ ...row, metricId: item.id, label: item.label, href: item.href }));
  });
}
