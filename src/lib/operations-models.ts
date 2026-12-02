import { z } from "zod";
import { expenseBillSchema } from "./expense-bill";
import {
  required,
  optional,
  positive,
  optionalQuantity,
  daySchema,
  optionalPhoto,
  projectBase,
  consumptionAreas,
  activeStatuses,
} from "./schema-fields";
export const issueTypes = [
  "Machinery Breakdown",
  "Store Equipment Breakdown",
  "Safety",
  "Quality",
  "Material",
  "Site Condition",
  "Other",
] as const;
export const severities = ["Low", "Medium", "High", "Critical"] as const;
export const issueStatuses = ["Open", "In Progress", "Resolved"] as const;
export const workStatuses = ["Started", "Ongoing", "Completed"] as const;
export const paymentModes = [
  "Cash",
  "UPI",
  "Bank Transfer",
  "Cheque",
  "Other",
] as const;
export const initialAccountCategories = [
  "Diesel",
  "Material Purchase",
  "Labour",
  "Machinery",
  "Maintenance",
  "Transport",
  "Site Expense",
  "Advance",
  "Other",
] as const;
export const storeItemStatuses = ["Active", "Inactive", "Maintenance"] as const;
export const storeItemSchema = z.object({
  ...projectBase,
  name: required,
  category: optional,
  specification: optional,
  totalQuantity: z.number().finite().min(0).max(1e9),
  unit: required,
  status: z.enum(storeItemStatuses),
  notes: optional,
});
export const storeUsageSchema = z.object({
  ...projectBase,
  storeItemId: required,
  date: daySchema,
  used: z.enum(["Yes", "No"]),
  quantity: optionalQuantity,
  team: optional,
  workArea: optional,
  notes: optional,
});
export const workActivitySchema = z.object({
  ...projectBase,
  name: required,
  defaultUnit: optional,
  status: z.enum(activeStatuses),
});
export const workLogSchema = z
  .object({
    ...projectBase,
    date: daySchema,
    activityId: required,
    location: optional,
    quantity: optionalQuantity,
    unit: optional,
    description: required,
    status: z.enum(workStatuses),
    notes: optional,
  })
  .superRefine((r, ctx) => {
    if (r.quantity !== null && !r.unit)
      ctx.addIssue({
        code: "custom",
        path: ["unit"],
        message: "Enter a unit for the measured quantity.",
      });
  });
export const accountCategorySchema = z.object({
  ...projectBase,
  name: required,
  status: z.enum(activeStatuses),
});
export const accountSchema = z.object({
  ...projectBase,
  entryNumber: required,
  date: daySchema,
  type: z.enum(["Expense", "Receipt"]),
  categoryId: z.string().trim().max(200).default(""),
  description: required,
  amount: positive,
  paymentMode: z.union([z.enum(paymentModes), z.literal("")]).default(""),
  party: z.string().trim().max(200).default(""),
  reference: optional,
  photo: expenseBillSchema,
  notes: optional,
}).superRefine((entry, ctx) => {
  if (entry.type !== "Receipt") return;
  for (const key of ["categoryId", "paymentMode", "party"] as const) {
    if (!entry[key]) ctx.addIssue({ code: "custom", path: [key], message: "This field is required." });
  }
});

export function validateNewExpenseBill(entry: Pick<AccountEntry, "type" | "photo">, previousType?: AccountEntry["type"]) {
  if (entry.type === "Expense" && previousType !== "Expense" && !entry.photo)
    throw new Error("Upload a bill before recording an expense.");
}
export const issueSchema = z
  .object({
    ...projectBase,
    date: daySchema,
    time: z
      .union([
        z.literal(""),
        z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a valid time."),
      ])
      .default(""),
    type: z.union([z.literal(""), z.enum(issueTypes)]).default(""),
    title: required,
    description: optional,
    severity: z.union([z.literal(""), z.enum(severities)]).default(""),
    status: z.enum(issueStatuses),
    machineId: optional,
    storeItemId: optional,
    location: optional,
    reportedBy: optional,
    photo: optionalPhoto,
    resolutionNotes: optional,
    resolvedDate: z.union([z.literal(""), daySchema]).default(""),
    resolvedAt: z.string().datetime().nullable().optional(),
    assignedTo: z.string().optional(),
    assignedToName: z.string().optional(),
    targetResolutionDate: z.union([z.literal(""), daySchema]).optional(),
    resolvedBy: z.string().optional(),
    resolvedByName: z.string().optional(),
  })
  .superRefine((r, ctx) => {
    if (r.resolvedDate && r.resolvedDate < r.date)
      ctx.addIssue({
        code: "custom",
        path: ["resolvedDate"],
        message: "Resolution date cannot be before the issue date.",
      });
    if (r.status !== "Resolved" && r.resolvedDate)
      ctx.addIssue({
        code: "custom",
        path: ["resolvedDate"],
        message: "Only resolved issues can have a resolution date.",
      });
  });
export const concreteSchema = z.object({
  ...projectBase,
  date: daySchema,
  quantity: positive,
  area: z.enum(consumptionAreas),
  grade: optional,
  pourLocation: optional,
  notes: optional,
});
export type StoreItem = z.infer<typeof storeItemSchema>;
export type StoreUsage = z.infer<typeof storeUsageSchema>;
export type WorkActivity = z.infer<typeof workActivitySchema>;
export type WorkLog = z.infer<typeof workLogSchema>;
export type AccountEntry = z.infer<typeof accountSchema>;
export type SiteIssue = z.infer<typeof issueSchema>;

export function issueIsOverdue(issue: Pick<SiteIssue, "status" | "targetResolutionDate">, day: string) {
  return issue.status !== "Resolved" && Boolean(issue.targetResolutionDate && issue.targetResolutionDate < day);
}
export type ConcreteConsumption = z.infer<typeof concreteSchema>;
