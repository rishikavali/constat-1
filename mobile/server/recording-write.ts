import { labourZoneTotal, type LabourZones } from "../../shared/labour-zones";
import { customMaterialStock, validateCustomMaterialStock } from "@/lib/custom-material";
import { customMetricSnapshot, customTrackingEntrySchema, validateMetricEntry, validateTrackingField } from "@/lib/custom-tracking";
import { defaultExtraParameters, validateDefaultValues } from "@/lib/default-tracking";
import { businessDay, entryTimeError } from "@/lib/entry-edit-window";
import { materialEntryPayload } from "@/lib/material-entry";
import { emptyDatabase, schemas } from "@/lib/models";
import { validateNewExpenseBill } from "@/lib/operations-models";
import { FieldValidationError } from "@/lib/schema-fields";
import { saveCloudRecord } from "@/lib/supabase/operations";
import { effectiveEntryParameters, recordedMaterialStock, validateVersionedValues, versionedTrackingEntrySchema } from "@/lib/versioned-tracking";
import { validateWorkItemQuantity, WORK_QUANTITY, WORK_REMOVED } from "@/lib/work-sheet";
import { ApiError } from "./errors";
import { defaultSnapshot, isMaterialMetric, materialNames, storedRecords, type RecordingScope, type Stored } from "./recording-data";
import { hasMaterialMovement, isWork, recordValues } from "./recording-fields";
import type { Client, SiteContext } from "./workspace";
import { writable } from "./workspace";

export function recordingNotice(context: SiteContext, metric: string, date: string, previous?: Stored) {
  if (context.site.readOnly) return "This site is read-only. Saved records are available.";
  if (!writable(context, metric)) return "You have view-only access.";
  return context.editIds === null ? undefined : entryTimeError(previous?.row, date, Date.now()) || undefined;
}

export function attachmentMode(metric: string, kind: Stored["kind"]) {
  return kind === "account" ? "accounts" as const : metric === "daily-work-notes" ? "diary" as const : undefined;
}

function validated<T>(result: { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }) {
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new FieldValidationError(String(issue.path[0] ?? ""), issue.message);
}

function checkMaterial(values: Record<string, string>) {
  if (!["Received", "Consumed"].includes(values.type))
    throw new FieldValidationError("type", "Choose Received or Consumed.");
  const quantity = Number(values.quantity);
  if (!values.quantity?.trim() || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1e12)
    throw new FieldValidationError("quantity", "Quantity must be a positive number.");
}

export function prepareRecord(scope: RecordingScope, context: SiteContext, kind: Stored["kind"], id: string, date: string,
  changes: Record<string, string>, previous: Stored | undefined, attachments: { id: string; path: string; caption: string }[], zones?: LabourZones): Stored {
  const metric = scope.metric;
  const stamp = new Date().toISOString();
  const common = { id, projectId: context.site.id, date, createdAt: previous?.row.createdAt ?? stamp, updatedAt: stamp };
  const original = recordValues(scope, previous);
  const values = { ...original, ...changes };
  const labourZones = metric === "labour" ? zones ??
    (previous?.kind === "labour" || previous?.kind === "versioned" ? previous.row.labourZones : undefined) : undefined;
  if (labourZones) values.count = String(labourZoneTotal(labourZones));
  if (hasMaterialMovement(scope, previous) && values.type === "Consumed") {
    for (const key of ["supplier", "reference", "vehicle"]) {
      if (original[key] === undefined) delete values[key];
      else values[key] = original[key];
    }
  }
  if (kind === "custom" && scope.definition) {
    if (isWork(scope)) values[WORK_REMOVED] = "No";
    if (hasMaterialMovement(scope, previous)) checkMaterial(values);
    const snapshot = previous?.kind === "custom" ? previous.row.definition ?? customMetricSnapshot(scope.definition) : customMetricSnapshot(scope.definition);
    const row = validated(customTrackingEntrySchema.safeParse({
      ...common, definitionId: scope.definition.id, definition: snapshot, value: "", values,
    }));
    validateMetricEntry(snapshot, row);
    if (isWork(scope)) {
      if (!values[WORK_QUANTITY]?.trim()) throw new FieldValidationError(WORK_QUANTITY, "Enter the quantity executed.");
      try { validateWorkItemQuantity(scope.definition, row); }
      catch (error) { throw new FieldValidationError(WORK_QUANTITY, (error as Error).message); }
    }
    return { kind, row };
  }

  const config = defaultSnapshot(scope, previous);
  if (kind === "versioned") {
    if (config.parameters.some(field => field.id === "date" && field.dataType === "date")) values.date = date;
    else if (date !== (previous?.row.date ?? businessDay()))
      throw new FieldValidationError("date", "This form uses its original record date.");
    if (isMaterialMetric(metric) && config.parameters.some(field => field.id === "type" && field.dataType === "text") &&
        config.parameters.some(field => field.id === "quantity" && field.dataType === "number")) checkMaterial(values);
    validateVersionedValues(config, values);
    const payload = previous ? values : Object.fromEntries(effectiveEntryParameters(config, values).flatMap(field =>
      values[field.id] === undefined ? [] : [[field.id, values[field.id]]]));
    return { kind, row: validated(versionedTrackingEntrySchema.safeParse({
      ...(previous?.kind === "versioned" ? previous.row : undefined),
      ...common, metricId: metric, definition: config, values: payload,
      ...(labourZones && { labourZones }),
      ...(metric === "daily-work-notes" ? { diaryPhotos: attachments } : {}),
    })) };
  }

  const extra = Object.fromEntries(defaultExtraParameters(config).flatMap(field =>
    values[field.id] === undefined ? [] : [[field.id, values[field.id]]]));
  for (const field of defaultExtraParameters(config)) {
    const value = extra[field.id]?.trim();
    if (!previous && field.required && !value) throw new FieldValidationError(field.id, `${field.name} is required.`);
    if (value) validateTrackingField(field, value);
  }
  validateDefaultValues(config, extra, !previous);
  const legacyBase = { ...previous?.row, ...common, trackingValues: extra };
  const number = (key: string) => values[key]?.trim() ? Number(values[key]) : NaN;
  if (kind === "material" && isMaterialMetric(metric)) {
    checkMaterial(values);
    const old = previous?.kind === "material" ? previous.row : undefined;
    return { kind, row: validated(schemas.transactions.safeParse({
      ...legacyBase, ...materialEntryPayload(values, old), ...common,
      material: materialNames[metric], quantity: number("quantity"),
    })) };
  }
  if (kind === "account") {
    const row = validated(schemas.accounts.safeParse({
      ...legacyBase, type: "Expense", entryNumber: previous?.kind === "account" ? previous.row.entryNumber : "AUTO",
      description: values.description, amount: number("amount"), photo: attachments[0]?.path ?? "",
    }));
    try { validateNewExpenseBill(row, previous?.kind === "account" ? "Expense" : undefined); }
    catch (error) { throw new FieldValidationError("attachments", (error as Error).message); }
    return { kind, row };
  }
  if (kind === "issue") {
    const old = previous?.kind === "issue" ? previous.row : undefined;
    const status = values.status || "Open";
    return { kind, row: validated(schemas.issues.safeParse({
      ...legacyBase, title: values.title, description: values.description, status, assignedTo: values.assignedTo ?? "",
      targetResolutionDate: values.targetResolutionDate ?? "", resolutionNotes: status === "Resolved" ? values.resolutionNotes ?? "" : "",
      resolvedDate: status === "Resolved" ? old?.resolvedDate || businessDay() : "",
    })) };
  }
  if (kind === "store") {
    return { kind, row: validated(schemas.storeUsage.safeParse({
      ...legacyBase, storeItemId: values.storeItemId, used: values.used, quantity: previous?.kind === "store" ? previous.row.quantity : null,
    })) };
  }
  if (kind === "labour") {
    return { kind, row: validated(schemas.labour.safeParse({ ...legacyBase, count: number("count"), notes: values.notes, labourZones })) };
  }
  if (kind === "attendance") {
    return { kind, row: validated(schemas.attendance.safeParse({ ...legacyBase, status: values.status, notes: values.notes })) };
  }
  throw new ApiError(400, "This form is unavailable.");
}

export async function materialStock(client: Client, context: SiteContext, scope: RecordingScope, unit: string, exclude?: string) {
  const rows = await storedRecords(client, context, scope.metric);
  const db = emptyDatabase();
  for (const entry of rows) {
    if (entry.row.id === exclude) continue;
    if (entry.kind === "material") db.transactions.push(entry.row);
    if (entry.kind === "versioned") db.defaultTrackingEntries.push(entry.row);
    if (entry.kind === "custom") db.customTrackingEntries.push(entry.row);
  }
  const totals = scope.definition ? customMaterialStock(db.customTrackingEntries, scope.definition)
    : isMaterialMetric(scope.metric) ? recordedMaterialStock(db, context.site.id, scope.metric) : [];
  return { db, available: totals.find(bucket => bucket.unit === unit)?.available ?? 0 };
}

export async function validateStock(client: Client, context: SiteContext, scope: RecordingScope, candidate: Stored) {
  const values = recordValues(scope, candidate);
  const unit = candidate.kind === "custom" ? candidate.row.definition?.parameters?.find(field => field.id === "quantity")?.unit
    : defaultSnapshot(scope, candidate).parameters.find(field => field.id === "quantity" && field.dataType === "number")?.unit;
  if (!unit || !["Received", "Consumed"].includes(values.type)) return;
  const { db, available } = await materialStock(client, context, scope, unit, candidate.row.id);
  // Database stock triggers still check both the old bucket and the new one
  // under their existing transaction lock.
  if (candidate.kind === "custom" && scope.definition) {
    try { validateCustomMaterialStock(db, scope.definition, candidate.row); }
    catch (error) { throw new FieldValidationError("quantity", (error as Error).message); }
  } else if (available + Number(values.quantity) * (values.type === "Consumed" ? -1 : 1) < -1e-6) {
    throw new FieldValidationError("quantity", `Insufficient stock in ${unit}.`);
  }
}

export async function writeRecord(client: Client, context: SiteContext, scope: RecordingScope, candidate: Stored, revision: string | null) {
  const definitions = scope.definition ? [scope.definition] : [];
  const args = [context.companyId, definitions, revision !== null, revision ?? undefined] as const;
  switch (candidate.kind) {
    case "versioned": return saveCloudRecord(client, "defaultTrackingEntries", candidate.row, ...args);
    case "custom": return saveCloudRecord(client, "customTrackingEntries", candidate.row, ...args);
    case "material": return saveCloudRecord(client, "transactions", candidate.row, ...args);
    case "account": return saveCloudRecord(client, "accounts", candidate.row, ...args);
    case "issue": return saveCloudRecord(client, "issues", candidate.row, ...args);
    case "store": return saveCloudRecord(client, "storeUsage", candidate.row, ...args);
    case "labour": return saveCloudRecord(client, "labour", candidate.row, ...args);
    case "attendance": {
      const { row } = candidate;
      const result = await client.from("technical_attendance").update({ status: row.status === "Present" ? "present" : "absent", notes: row.notes })
        .eq("id", row.id).eq("organization_id", context.companyId).eq("project_id", context.site.id).eq("record_date", row.date)
        .eq("updated_at", revision!).select("id").single();
      if (result.error) throw result.error;
      return result.data;
    }
  }
}
