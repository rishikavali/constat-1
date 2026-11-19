import { z } from "zod";
export const materials = [
  "Steel",
  "Cement",
  "Coarse Aggregate",
  "Fine Aggregate",
] as const;
export const units: Record<MaterialType, string> = {
  Steel: "tonnes",
  Cement: "bags",
  "Coarse Aggregate": "m³",
  "Fine Aggregate": "m³",
};
export type MaterialType = (typeof materials)[number];
import {
  required,
  optional,
  positive,
  base,
  projectBase,
  daySchema,
  photoSchema,
  optionalPhoto,
  consumptionAreas,
} from "./schema-fields";
import {
  storeItemSchema,
  storeUsageSchema,
  workActivitySchema,
  workLogSchema,
  accountCategorySchema,
  accountSchema,
  issueSchema,
  concreteSchema,
} from "./operations-models";
import {
  customTrackingDefinitionSchema,
  customTrackingEntrySchema,
} from "./custom-tracking";
import { versionedTrackingEntrySchema } from "./versioned-tracking";
import { trackingWorkspaceSchema } from "./tracking-workspace";
import { workItemRateEventSchema } from "./work-sheet";
export { daySchema, photoSchema, consumptionAreas } from "./schema-fields";
export const companySchema = z.object({ ...base, name: required });
export const projectSchema = z.object({
  ...base,
  companyId: required,
  nextAccountNumber: z.number().int().positive().default(1),
  name: required,
  siteName: required,
  location: required,
  description: optional,
  // Legacy dates are retained on old records; new sites await verified payment.
  startDate: z.union([daySchema, z.literal("")]).default(""),
  status: z.enum(["Active", "On Hold", "Completed"]),
});
export const machineSchema = z.object({
  ...projectBase,
  name: required,
  type: required,
  identification: optional,
  meterUnit: z.enum(["", "Hours", "Kilometres"]).optional(),
  status: z.enum(["Active", "Maintenance", "Inactive"]),
});
export const dieselSchema = z
  .object({
    ...projectBase,
    machineId: required,
    date: daySchema,
    litres: positive,
    // Retained for historical fills and existing calculations; new entries save a total amount.
    costPerLitre: z.number().finite().min(0).max(1e9),
    amount: z.number().finite().min(0, "Amount must be 0 or greater.").max(1e9).nullable().optional(),
    meterReading: z.number().finite().min(0).max(1e12),
    meterUnit: z.string().trim().max(50).optional(),
    photo: photoSchema,
    billPhoto: optionalPhoto,
    legacyMissingBill: z.boolean().default(false),
    notes: optional,
  })
  .superRefine((r, ctx) => {
    if (!r.billPhoto && !r.legacyMissingBill)
      ctx.addIssue({
        code: "custom",
        path: ["billPhoto"],
        message: "Upload the diesel bill photo.",
      });
  });
export const employeeTypes = ["Technical", "Non-Technical"] as const;
export type EmployeeType = (typeof employeeTypes)[number];
export const employeeTypeOf = (employee: { employeeType?: EmployeeType }) => employee.employeeType ?? "Technical";
export const employeeSchema = z.object({
  ...projectBase,
  name: required,
  designation: required,
  employeeType: z.enum(employeeTypes).optional(),
  code: optional,
  status: z.enum(["Active", "Inactive"]),
});
export const attendanceSchema = z.object({
  ...projectBase,
  employeeId: required,
  date: daySchema,
  status: z.enum(["Present", "Absent"]),
  notes: optional,
});
export const labourSchema = z.object({
  ...projectBase,
  date: daySchema,
  count: z.number().int("Enter a whole number.").min(0).max(100000),
  notes: optional,
});
export const materialSchema = z
  .object({
    ...projectBase,
    material: z.enum(materials),
    type: z.enum(["Received", "Consumed"]),
    quantity: positive,
    date: daySchema,
    supplier: optional,
    reference: optional,
    vehicle: optional,
    area: z.union([z.literal(""), z.enum(consumptionAreas)]).default(""),
    legacyAreaMissing: z.boolean().default(false),
    notes: optional,
  })
  .superRefine((r, ctx) => {
    if (r.material !== "Steel" && r.area)
      ctx.addIssue({
        code: "custom",
        path: ["area"],
        message: "Consumption area only applies to steel.",
      });
  });
export const databaseSchema = z.object({
  version: z.literal(3),
  companies: z.array(companySchema),
  projects: z.array(projectSchema),
  machines: z.array(machineSchema),
  diesel: z.array(dieselSchema),
  employees: z.array(employeeSchema),
  attendance: z.array(attendanceSchema),
  labour: z.array(labourSchema),
  transactions: z.array(materialSchema),
  storeItems: z.array(storeItemSchema),
  storeUsage: z.array(storeUsageSchema),
  workActivities: z.array(workActivitySchema),
  workLogs: z.array(workLogSchema),
  accountCategories: z.array(accountCategorySchema),
  accounts: z.array(accountSchema),
  issues: z.array(issueSchema),
  concrete: z.array(concreteSchema),
  customTrackingDefinitions: z.array(customTrackingDefinitionSchema),
  customTrackingEntries: z.array(customTrackingEntrySchema),
  workItemRateEvents: z.array(workItemRateEventSchema).default([]),
  trackingWorkspaces: z.array(trackingWorkspaceSchema).default([]),
  defaultTrackingEntries: z.array(versionedTrackingEntrySchema).default([]),
});
export type Database = z.infer<typeof databaseSchema>;
export type Company = z.infer<typeof companySchema>;
export type Project = z.infer<typeof projectSchema>;
export type Machine = z.infer<typeof machineSchema>;
export type DieselLog = z.infer<typeof dieselSchema>;
export type TechnicalEmployee = z.infer<typeof employeeSchema>;
export type TechnicalAttendance = z.infer<typeof attendanceSchema>;
export type LabourAttendance = z.infer<typeof labourSchema>;
export type MaterialTransaction = z.infer<typeof materialSchema>;
export type Collection = Exclude<keyof Database, "version">;
export type RecordFor<K extends Collection> = Database[K][number];
export const schemas = {
  companies: companySchema,
  projects: projectSchema,
  machines: machineSchema,
  diesel: dieselSchema,
  employees: employeeSchema,
  attendance: attendanceSchema,
  labour: labourSchema,
  transactions: materialSchema,
  storeItems: storeItemSchema,
  storeUsage: storeUsageSchema,
  workActivities: workActivitySchema,
  workLogs: workLogSchema,
  accountCategories: accountCategorySchema,
  accounts: accountSchema,
  issues: issueSchema,
  concrete: concreteSchema,
  customTrackingDefinitions: customTrackingDefinitionSchema,
  customTrackingEntries: customTrackingEntrySchema,
  workItemRateEvents: workItemRateEventSchema,
  trackingWorkspaces: trackingWorkspaceSchema,
  defaultTrackingEntries: versionedTrackingEntrySchema,
};
export const emptyDatabase = (): Database => ({
  version: 3,
  companies: [],
  projects: [],
  machines: [],
  diesel: [],
  employees: [],
  attendance: [],
  labour: [],
  transactions: [],
  storeItems: [],
  storeUsage: [],
  workActivities: [],
  workLogs: [],
  accountCategories: [],
  accounts: [],
  issues: [],
  concrete: [],
  customTrackingDefinitions: [],
  customTrackingEntries: [],
  workItemRateEvents: [],
  trackingWorkspaces: [],
  defaultTrackingEntries: [],
});
