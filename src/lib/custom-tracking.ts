import { z } from "zod";
import type { Database } from "./models";
import {
  activeStatuses,
  daySchema,
  optional,
  projectBase,
  required,
} from "./schema-fields";

export const customTrackingDataTypes = [
  "number",
  "text",
  "yes_no",
  "date",
] as const;
export const trackingParameterSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-zA-Z0-9_-]+$/),
    name: z.string().trim().min(1, "Name each parameter.").max(200),
    dataType: z.enum(customTrackingDataTypes),
    unit: z.string().trim().max(50),
    required: z.boolean(),
    showOnDashboard: z.boolean(),
  })
  .superRefine((parameter, ctx) => {
    if (
      parameter.dataType !== "number" &&
      (parameter.unit || parameter.showOnDashboard)
    )
      ctx.addIssue({
        code: "custom",
        message: "Only number parameters can have units or dashboard totals.",
      });
  });
export const customTrackingDefinitionSchema = z
  .object({
    ...projectBase,
    name: required,
    description: optional,
    // Retained for older definitions and their single-value records.
    dataType: z.enum(customTrackingDataTypes),
    unit: z.string().trim().max(50).default(""),
    showOnDashboard: z.boolean().default(false),
    status: z.enum(activeStatuses),
    hasRecordedHistory: z.boolean().optional(),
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
        message: "Parameter names and IDs must be unique within a metric.",
      });
  });
export const customTrackingEntrySchema = z.object({
  ...projectBase,
  definitionId: required,
  date: daySchema,
  value: z.string().trim().max(2000),
  values: z.record(z.string(), z.string().trim().max(2000)).optional(),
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
  };
export function metricParameters(
  definition: CustomTrackingDefinition,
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
}
export function validateMetricEntry(
  definition: CustomTrackingDefinition,
  entry: CustomTrackingEntry,
  requireAll = true,
) {
  if (entry.values === undefined) validateCustomTrackingValue(definition, entry.value);
  const parameters = metricParameters(definition);
  const values = entryParameterValues(entry);
  if (Object.keys(values).some((id) => !parameters.some((p) => p.id === id)))
    throw new Error("This record contains an unknown parameter.");
  for (const parameter of parameters) {
    const value = values[parameter.id]?.trim() ?? "";
    if (!value) {
      if (requireAll && parameter.required)
        throw new Error(`${parameter.name} is required.`);
    } else validateCustomTrackingValue(parameter, value);
  }
}
export function protectMetricHistory(
  previous: CustomTrackingDefinition,
  next: CustomTrackingDefinition,
  hasHistory: boolean,
) {
  if (!hasHistory) return;
  if (previous.dataType !== next.dataType || previous.unit !== next.unit.trim())
    throw new Error(
      "The type and unit cannot change after values have been recorded.",
    );
  for (const parameter of metricParameters(previous)) {
    const replacement = metricParameters(next).find(
      (p) => p.id === parameter.id,
    );
    if (
      !replacement ||
      replacement.dataType !== parameter.dataType ||
      replacement.unit !== parameter.unit
    )
      throw new Error(
        "Recorded parameters must be kept with the same type and unit. Add a new parameter instead.",
      );
  }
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
      metricParameters(definition)
        .filter((p) => p.dataType === "number" && p.showOnDashboard)
        .map((parameter) => {
          const values = db.customTrackingEntries
            .filter(
              (entry) =>
                entry.projectId === projectId &&
                entry.definitionId === definition.id &&
                (!from || entry.date >= from) &&
                (!to || entry.date <= to),
            )
            .map((entry) => entryParameterValues(entry)[parameter.id])
            .filter((value) => value !== undefined && value.trim() !== "");
          return {
            definition,
            key: `${definition.id}:${parameter.id}`,
            label: definition.parameters
              ? `${definition.name} · ${parameter.name}`
              : definition.name,
            unit: parameter.unit,
            count: values.length,
            total: values.reduce((sum, value) => sum + Number(value), 0),
          };
        }),
    );
}
