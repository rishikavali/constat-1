import { z } from "zod";
import type { Database } from "./models";
import {
  activeStatuses,
  daySchema,
  FieldValidationError,
  optional,
  projectBase,
  required,
} from "./schema-fields";

export const customTrackingDataTypes = [
  "number",
  "text",
  "yes_no",
  "date",
  "dropdown",
] as const;
const originalMetricDataTypes = ["number", "text", "yes_no", "date"] as const;
export const dropdownChoiceSchema = z.object({ id: z.string().uuid(), label: z.string().trim().min(1).max(200) });
export const dropdownValueSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("choice"), choiceId: z.string().uuid(), label: z.string().trim().min(1).max(200) }),
  z.object({ kind: z.literal("record"), sourceMetricId: z.string().regex(/^(?:custom:[0-9a-f-]{36}|machinery|employees|non-technical-employees)$/),
    recordId: z.string().uuid(), label: z.string().trim().min(1).max(2000) }),
]);
export const trackingParameterSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-zA-Z0-9_-]+$/),
    name: z.string().trim().min(1, "Name each field.").max(200),
    dataType: z.enum(customTrackingDataTypes),
    unit: z.string().trim().max(50),
    required: z.boolean(),
    showOnDashboard: z.boolean(),
    sourceMetricId: z.string().optional(),
    choices: z.array(dropdownChoiceSchema).max(100).optional(),
  })
  .superRefine((parameter, ctx) => {
    if (
      parameter.dataType !== "number" &&
      (parameter.unit || parameter.showOnDashboard)
    )
      ctx.addIssue({
        code: "custom",
        message: "Only number fields can have units or dashboard totals.",
      });
    if (parameter.dataType === "dropdown") {
      if (parameter.sourceMetricId !== undefined) {
        if (!/^(?:custom:[0-9a-f-]{36}|machinery|employees|non-technical-employees)$/.test(parameter.sourceMetricId) || parameter.choices?.length)
          ctx.addIssue({ code: "custom", message: "Choose one existing source list." });
      } else if (!parameter.choices?.length || new Set(parameter.choices.map(choice => choice.id)).size !== parameter.choices.length ||
        new Set(parameter.choices.map(choice => choice.label.toLowerCase())).size !== parameter.choices.length)
        ctx.addIssue({ code: "custom", message: "Enter at least one unique dropdown choice." });
    } else if (parameter.sourceMetricId || parameter.choices?.length)
      ctx.addIssue({ code: "custom", message: "Only dropdown fields can have choices or a source list." });
  });
export const customTrackingConfigurationSchema = z
  .object({
    id: required,
    name: required,
    description: optional,
    // Retained for older definitions and their single-value records.
    dataType: z.enum(originalMetricDataTypes),
    unit: z.string().trim().max(50).default(""),
    showOnDashboard: z.boolean().default(false),
    status: z.enum(activeStatuses),
    version: z.number().int().min(1).optional(),
    parameters: z.array(trackingParameterSchema).min(1).max(20).optional(),
  })
  .superRefine((definition, ctx) => {
    if (definition.dataType !== "number" && definition.unit)
      ctx.addIssue({
        code: "custom",
        path: ["unit"],
        message: "Units can only be used with number metrics.",
      });
    if (definition.dataType !== "number" && definition.showOnDashboard)
      ctx.addIssue({
        code: "custom",
        path: ["showOnDashboard"],
        message: "Only number metrics can appear on the dashboard.",
      });
    if (definition.status === "Inactive" && definition.showOnDashboard)
      ctx.addIssue({
        code: "custom",
        path: ["showOnDashboard"],
        message: "Inactive metrics cannot appear on the dashboard.",
      });
    const parameters = definition.parameters ?? [];
    if (
      new Set(parameters.map((p) => p.id)).size !== parameters.length ||
      new Set(parameters.map((p) => p.name.toLowerCase())).size !==
        parameters.length
    )
      ctx.addIssue({
        code: "custom",
        path: ["parameters"],
        message: "Field names and IDs must be unique within a metric.",
      });
  });
export const customTrackingDefinitionSchema =
  customTrackingConfigurationSchema.safeExtend({
    ...projectBase,
    metricRole: z.enum(["register", "activity"]).optional(),
    hasRecordedHistory: z.boolean().optional(),
    serverUpdatedAt: z.string().optional(),
    configurationVersions: z
      .array(customTrackingConfigurationSchema)
      .optional(),
  });
export type CustomTrackingConfiguration = z.infer<
  typeof customTrackingConfigurationSchema
>;
export function customMetricSnapshot(definition: CustomTrackingConfiguration) {
  return customTrackingConfigurationSchema.parse({
    ...definition,
    version: definition.version ?? 1,
  });
}
export function customEntryDefinition(
  entry: CustomTrackingEntry,
  current: CustomTrackingConfiguration,
) {
  if (entry.definition) return entry.definition;
  const snapshot = customMetricSnapshot(current);
  // Before versioning, newly required fields could be absent in older records.
  // Preserve that omission in the baseline instead of retroactively requiring them.
  const values = entryParameterValues(entry);
  return {
    ...snapshot,
    ...(snapshot.parameters
      ? {
          parameters: snapshot.parameters.map((p) =>
            p.required && !values[p.id]?.trim() ? { ...p, required: false } : p,
          ),
        }
      : {}),
  };
}
export function advanceCustomConfiguration(
  previous: CustomTrackingDefinition | undefined,
  next: CustomTrackingDefinition,
) {
  if (
    previous &&
    (previous.id !== next.id || previous.projectId !== next.projectId)
  )
    throw new Error("Metrics cannot move to another site.");
  const old = previous ? customMetricSnapshot(previous) : undefined;
  const current = customMetricSnapshot({ ...next, version: old?.version ?? 1 });
  const changed = !!old && JSON.stringify(old) !== JSON.stringify(current);
  const snapshot = {
    ...current,
    version: changed ? (old?.version ?? 1) + 1 : current.version,
  };
  const history = previous?.configurationVersions?.length
    ? previous.configurationVersions
    : old
      ? [old]
      : [];
  return {
    ...next,
    version: snapshot.version,
    configurationVersions: !old || changed ? [...history, snapshot] : history,
  };
}
export const customTrackingEntrySchema = z.object({
  ...projectBase,
  definitionId: required,
  definition: customTrackingConfigurationSchema.optional(),
  date: daySchema,
  value: z.string().trim().max(2000),
  values: z.record(z.string(), z.string().trim().max(2000)).optional(),
  archivedAt: z.string().datetime().nullable().optional(),
});
export type TrackingParameter = z.infer<typeof trackingParameterSchema>;
export type CustomTrackingDefinition = z.infer<
  typeof customTrackingDefinitionSchema
>;
export type CustomTrackingEntry = z.infer<typeof customTrackingEntrySchema>;
export type CustomTrackingDataType = (typeof customTrackingDataTypes)[number];
export const customTrackingTypeLabels: Record<CustomTrackingDataType, string> =
  {
    number: "Number",
    text: "Text",
    yes_no: "Yes / No",
    date: "Date",
    dropdown: "Dropdown",
  };
export function metricParameters(
  definition: CustomTrackingConfiguration,
): TrackingParameter[] {
  return (
    definition.parameters ?? [
      {
        id: "value",
        name: definition.name,
        dataType: definition.dataType,
        unit: definition.unit,
        required: true,
        showOnDashboard: definition.showOnDashboard,
      },
    ]
  );
}
export function entryParameterValues(
  entry: CustomTrackingEntry,
): Record<string, string> {
  return entry.values ?? { value: entry.value };
}
export function validateCustomTrackingValue(
  definition: Pick<TrackingParameter, "dataType">,
  value: string,
) {
  const trimmed = value.trim();
  if (!trimmed) throw new Error("Enter a value.");
  if (
    definition.dataType === "number" &&
    (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(trimmed) ||
      !Number.isFinite(Number(trimmed)) ||
      Math.abs(Number(trimmed)) > 1e12)
  )
    throw new Error("Enter a valid number between -1 trillion and 1 trillion.");
  if (definition.dataType === "yes_no" && !["Yes", "No"].includes(trimmed))
    throw new Error("Choose Yes or No.");
  if (definition.dataType === "date" && !daySchema.safeParse(trimmed).success)
    throw new Error("Choose a valid date value.");
  if (definition.dataType === "dropdown") {
    try { dropdownValueSchema.parse(JSON.parse(trimmed)); }
    catch { throw new Error("Choose a valid dropdown item."); }
  }
}
/** Preserve the value rules while identifying the field that needs correction. */
export function validateTrackingField(parameter: Pick<TrackingParameter, "id" | "dataType">, value: string) {
  try {
    validateCustomTrackingValue(parameter, value);
  } catch (error) {
    if (error instanceof Error) throw new FieldValidationError(parameter.id, error.message);
    throw error;
  }
}

export function validateMetricEntry(
  definition: CustomTrackingConfiguration,
  entry: CustomTrackingEntry,
  requireAll = true,
) {
  definition = entry.definition ?? definition;
  if (entry.values === undefined)
    validateTrackingField({ id: "value", dataType: definition.dataType }, entry.value);
  const parameters = metricParameters(definition);
  const values = entryParameterValues(entry);
  if (Object.keys(values).some((id) => !parameters.some((p) => p.id === id)))
    throw new Error("This record contains an unknown parameter.");
  for (const parameter of parameters) {
    const value = values[parameter.id]?.trim() ?? "";
    if (!value) {
      if (requireAll && parameter.required)
        throw new FieldValidationError(parameter.id, `${parameter.name} is required.`);
    } else {
      validateTrackingField(parameter, value);
      if (parameter.dataType === "dropdown") {
        const selected = dropdownValueSchema.parse(JSON.parse(value));
        if (parameter.sourceMetricId ? selected.kind !== "record" || selected.sourceMetricId !== parameter.sourceMetricId
          : selected.kind !== "choice" || !parameter.choices?.some(choice => choice.id === selected.choiceId))
          throw new FieldValidationError(parameter.id, `${parameter.name} must use its configured choices.`);
      }
    }
  }
}
// Shared with preloaded-template totals: field identity and recorded unit form the boundary.
export function numericParameterSummaries(
  selected: TrackingParameter[],
  records: Array<{
    parameters: TrackingParameter[];
    values: Record<string, string>;
  }>,
) {
  const groups = new Map<
    string,
    {
      key: string;
      parameterId: string;
      name: string;
      unit: string;
      count: number;
      total: number;
    }
  >();
  for (const p of selected.filter(
    (p) => p.dataType === "number" && p.showOnDashboard,
  )) {
    const key = `${p.id}:${p.unit}`;
    groups.set(key, {
      key,
      parameterId: p.id,
      name: p.name,
      unit: p.unit,
      count: 0,
      total: 0,
    });
  }
  for (const record of records)
    for (const p of record.parameters) {
      if (
        p.dataType !== "number" ||
        !selected.some(
          (q) => q.id === p.id && q.dataType === "number" && q.showOnDashboard,
        )
      )
        continue;
      const value = record.values[p.id];
      if (!value?.trim()) continue;
      const key = `${p.id}:${p.unit}`,
        group = groups.get(key) ?? {
          key,
          parameterId: p.id,
          name: p.name,
          unit: p.unit,
          count: 0,
          total: 0,
        };
      group.count++;
      group.total += Number(value);
      groups.set(key, group);
    }
  return [...groups.values()];
}
export function customMetricSummaries(
  db: Database,
  projectId: string,
  from: string,
  to: string,
) {
  return db.customTrackingDefinitions
    .filter((d) => d.projectId === projectId && d.status === "Active")
    .flatMap((definition) =>
      numericParameterSummaries(
        metricParameters(definition),
        db.customTrackingEntries
          .filter(
            (entry) =>
              entry.projectId === projectId &&
              entry.definitionId === definition.id &&
              (!from || entry.date >= from) &&
              (!to || entry.date <= to),
          )
          .map((entry) => ({
            parameters: metricParameters(
              customEntryDefinition(entry, definition),
            ),
            values: entryParameterValues(entry),
          })),
      ).map((total) => ({
        ...total,
        definition,
        key: `${definition.id}:${total.key}`,
        label: definition.parameters
          ? `${definition.name} · ${total.name}`
          : definition.name,
      })),
    );
}

/** Original server revisions captured when a configuration editor opens. */
export type TrackingMetricRevision = {
  mode: "create" | "edit";
  metricUpdatedAt: string | null;
  workspaceUpdatedAt: string | null;
};
