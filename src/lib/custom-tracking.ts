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

export const customTrackingDefinitionSchema = z
  .object({
    ...projectBase,
    name: required,
    description: optional,
    dataType: z.enum(customTrackingDataTypes),
    unit: z.string().trim().max(50).default(""),
    showOnDashboard: z.boolean().default(false),
    status: z.enum(activeStatuses),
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
  });

export const customTrackingEntrySchema = z.object({
  ...projectBase,
  definitionId: required,
  date: daySchema,
  value: z.string().trim().min(1, "Enter a value.").max(2000),
});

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

export function validateCustomTrackingValue(
  definition: Pick<CustomTrackingDefinition, "dataType">,
  value: string,
) {
  const trimmed = value.trim();
  if (!trimmed) throw new Error("Enter a value.");
  if (definition.dataType === "number") {
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || Math.abs(parsed) > 1e12)
      throw new Error(
        "Enter a valid number between -1 trillion and 1 trillion.",
      );
  }
  if (definition.dataType === "yes_no" && !["Yes", "No"].includes(trimmed))
    throw new Error("Choose Yes or No.");
  if (definition.dataType === "date" && !daySchema.safeParse(trimmed).success)
    throw new Error("Choose a valid date value.");
}

export function customMetricSummaries(
  db: Database,
  projectId: string,
  from: string,
  to: string,
) {
  return db.customTrackingDefinitions
    .filter(
      (definition) =>
        definition.projectId === projectId &&
        definition.status === "Active" &&
        definition.dataType === "number" &&
        definition.showOnDashboard,
    )
    .map((definition) => {
      const entries = db.customTrackingEntries.filter(
        (entry) =>
          entry.projectId === projectId &&
          entry.definitionId === definition.id &&
          (!from || entry.date >= from) &&
          (!to || entry.date <= to),
      );
      return {
        definition,
        count: entries.length,
        total: entries.reduce((sum, entry) => sum + Number(entry.value), 0),
      };
    });
}
