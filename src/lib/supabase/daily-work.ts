import { entryRuleMessage } from "@/lib/entry-edit-window";
import type { WorkActivity, WorkLog } from "@/lib/operations-models";
import type { Database } from "./database.types";
import { trackingValuesFromRow } from "@/lib/default-tracking";

export type WorkActivityRow =
  Database["public"]["Tables"]["work_activities"]["Row"];
export type WorkActivityInsert =
  Database["public"]["Tables"]["work_activities"]["Insert"];
export type WorkActivityUpdate =
  Database["public"]["Tables"]["work_activities"]["Update"];
export type WorkLogRow = Database["public"]["Tables"]["work_logs"]["Row"];
export type WorkLogInsert =
  Database["public"]["Tables"]["work_logs"]["Insert"];
export type WorkLogUpdate =
  Database["public"]["Tables"]["work_logs"]["Update"];

const activityStatus = {
  active: "Active",
  inactive: "Inactive",
} as const;

const databaseActivityStatus = {
  Active: "active",
  Inactive: "inactive",
} as const;

const workStatus = {
  started: "Started",
  ongoing: "Ongoing",
  completed: "Completed",
} as const;

const databaseWorkStatus = {
  Started: "started",
  Ongoing: "ongoing",
  Completed: "completed",
} as const;

export function workActivityFromRow(row: WorkActivityRow): WorkActivity {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    defaultUnit: row.default_unit ?? "",
    status: activityStatus[row.status],
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function workActivityToInsert(
  activity: WorkActivity,
  organizationId: string,
): WorkActivityInsert {
  return {
    id: activity.id,
    organization_id: organizationId,
    project_id: activity.projectId,
    name: activity.name.trim(),
    default_unit: activity.defaultUnit.trim() || null,
    status: databaseActivityStatus[activity.status],
  };
}

export function workActivityToUpdate(
  activity: WorkActivity,
): WorkActivityUpdate {
  return {
    name: activity.name.trim(),
    default_unit: activity.defaultUnit.trim() || null,
    status: databaseActivityStatus[activity.status],
  };
}

export function workLogFromRow(row: WorkLogRow): WorkLog {
  return {
    ...trackingValuesFromRow(row),
    id: row.id,
    projectId: row.project_id,
    entryCreatedAt: row.entry_created_at ? new Date(row.entry_created_at).toISOString() : null,
    date: row.record_date,
    activityId: row.activity_id,
    location: row.location ?? "",
    quantity: row.quantity,
    unit: row.unit ?? "",
    description: row.description,
    status: workStatus[row.status],
    notes: row.notes ?? "",
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function workLogToInsert(
  log: WorkLog,
  organizationId: string,
): WorkLogInsert {
  return {
    id: log.id,
    ...(log.trackingValues?{tracking_values:log.trackingValues}:{}),
    organization_id: organizationId,
    project_id: log.projectId,
    activity_id: log.activityId,
    record_date: log.date,
    location: log.location.trim() || null,
    quantity: log.quantity,
    unit: log.unit.trim() || null,
    description: log.description.trim(),
    status: databaseWorkStatus[log.status],
    notes: log.notes.trim() || null,
  };
}

export function workLogToUpdate(log: WorkLog): WorkLogUpdate {
  return {
    ...(log.trackingValues?{tracking_values:log.trackingValues}:{}),
    activity_id: log.activityId,
    record_date: log.date,
    location: log.location.trim() || null,
    quantity: log.quantity,
    unit: log.unit.trim() || null,
    description: log.description.trim(),
    status: databaseWorkStatus[log.status],
    notes: log.notes.trim() || null,
  };
}

type SupabaseError = { code?: string; message?: string };

export function dailyWorkErrorMessage(error: SupabaseError) {
  if (entryRuleMessage(error.message)) return entryRuleMessage(error.message)!;
  if (error.code === "23505")
    return "An activity with this name already exists for the selected site.";
  if (error.code === "23503")
    return "This record is linked to site history and cannot be deleted. Mark the activity inactive instead.";
  if (error.code === "23514")
    return "One or more values are invalid. Check the form and try again.";
  if (error.code === "42501" || error.code === "PGRST301")
    return "You do not have permission to change this Daily Work record.";
  return "Daily Work could not be saved. Please try again.";
}
