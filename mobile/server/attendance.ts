import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { defaultExtraParameters, defaultMetricConfiguration, validateDefaultValues } from "@/lib/default-tracking";
import { entryWindowLocked, ENTRY_LOCKED } from "@/lib/entry-edit-window";
import { attendanceFromRow, operationalErrorMessage, versionedEntryFromRow } from "@/lib/supabase/operations";
import { readAllRows } from "@/lib/supabase/read-all";
import { flexibleTemplate, recordDefinition } from "@/lib/versioned-tracking";
import type { AttendanceDay } from "../shared/contracts";
import { ApiError, dataOrThrow } from "./errors";
import { fieldDefinition, readTracking, writable, type Client, type SiteContext } from "./workspace";

const revisionSchema = z.string().regex(/^[0-9a-f]{64}$/);
const conflict = "Newer attendance was saved. Review the saved attendance before trying again.";
const inputSchema = z.object({
  revision: revisionSchema.optional(),
  submissionId: z.uuid().optional(),
  entries: z.array(z.object({
    employeeId: z.uuid(),
    status: z.enum(["present", "absent"]),
    notes: z.string().trim().max(2000),
    values: z.record(z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/), z.string().max(450000)),
  }).strict()).min(1),
}).strict();

type AttendanceSnapshot = Pick<AttendanceDay, "revision" | "submissionApplied"> & {
  legacy: Database["public"]["Tables"]["technical_attendance"]["Row"][];
  configured: Database["public"]["Tables"]["default_tracking_entries"]["Row"][];
};

async function loadDay(client: Client, context: SiteContext, date: string, submissionId?: string) {
  const siteId = context.site.id;
  const { db, items } = await readTracking(client, context);
  const metric = items.find(item => item.id === "attendance");
  if (!metric) throw new ApiError(403, "Daily Attendance is unavailable for this site.");
  const config = defaultMetricConfiguration(db, siteId, "attendance");
  const [roster, rawSnapshot] = await Promise.all([
    readAllRows((from, to) => client.rpc("attendance_employee_roster", { target_project_id: siteId }, { count: "exact" })
      .order("id").range(from, to)),
    client.rpc("read_technical_attendance_day", {
      target_project_id: siteId, target_date: date, target_submission_id: submissionId,
    }),
  ]);
  // Marks and revision are issued from one database snapshot.
  const { revision, submissionApplied, legacy, configured } = dataOrThrow(rawSnapshot) as unknown as AttendanceSnapshot;
  const saved = new Map(legacy.map(row => [row.employee_id, attendanceFromRow(row)]));
  const byId = new Map(roster.data.map(person => [person.id, person]));
  const usesConfiguredForm = flexibleTemplate(config) || configured.length > 0;
  const notice = context.site.readOnly ? "This site is read-only. Saved records are available."
    : !writable(context, "attendance") ? "You have view-only access to attendance."
    : context.editIds !== null && entryWindowLocked({ date }, Date.now()) ? ENTRY_LOCKED
    : usesConfiguredForm ? "This day uses a configured attendance form."
    : undefined;
  const ids = new Set(saved.keys());
  if (!notice) for (const person of roster.data) if (person.status === "active") ids.add(person.id);
  const definitions = new Map([...ids].map(id => [id, recordDefinition(saved.get(id) ?? {}, config)]));
  const rows: AttendanceDay["rows"] = [...ids].map(id => {
    const person = byId.get(id);
    const mark = saved.get(id);
    const version = definitions.get(id)!;
    return {
      employeeId: id,
      name: person?.name ?? "Saved employee",
      designation: person?.designation ?? "",
      category: person?.employee_type === "technical" ? "Technical" : person ? "Non-technical" : "",
      recordId: mark?.id,
      saved: mark ? {
        status: mark.status === "Present" ? "present" : "absent",
        notes: mark.notes ?? "",
        values: mark.trackingValues ?? {},
      } : null,
      definition: fieldDefinition(defaultExtraParameters(version), version.version),
    };
  });
  rows.sort((a, b) => Number(b.category === "Technical") - Number(a.category === "Technical") ||
    a.name.localeCompare(b.name) || a.employeeId.localeCompare(b.employeeId));
  const day: AttendanceDay = {
    date, revision, submissionApplied, label: metric.label, canEdit: !notice && rows.length > 0, notice, rows, configured: usesConfiguredForm,
    configuredRecords: configured.map(row => {
      const entry = versionedEntryFromRow(row);
      return {
        id: entry.id,
        name: byId.get(entry.values.employeeId)?.name ?? entry.definition.name,
        definition: fieldDefinition(entry.definition.parameters, entry.definition.version),
        values: Object.fromEntries(entry.definition.parameters.map(field => [
          field.id, field.id === "employeeId" ? (byId.get(entry.values.employeeId)?.name ?? "Saved employee") : (entry.values[field.id] ?? ""),
        ])),
      };
    }),
  };
  return { day, definitions };
}

export async function attendanceDay(client: Client, context: SiteContext, date: string, submissionId?: string | null) {
  if (submissionId !== undefined && submissionId !== null && !z.uuid().safeParse(submissionId).success)
    throw new ApiError(400, "That attendance submission could not be checked.");
  return (await loadDay(client, context, date, submissionId ?? undefined)).day;
}

export async function saveAttendance(client: Client, context: SiteContext, date: string, body: unknown) {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "Review the attendance marks and notes before saving.");
  const { revision, submissionId, entries } = parsed.data;
  if (!revision || !submissionId) throw new ApiError(428,
    "Update ConStat to save attendance safely. Close and reopen the app to get the update, then review your draft.");

  const { day, definitions } = await loadDay(client, context, date, submissionId);
  if (!day.submissionApplied) {
    if (!day.canEdit) throw new ApiError(403, day.notice ?? "There are no employees to mark on this date.");
    if (day.revision !== revision) throw new ApiError(409, conflict);
    const marked = new Map(entries.map(entry => [entry.employeeId, entry]));
    if (marked.size !== day.rows.length || marked.size !== entries.length ||
        day.rows.some(row => !marked.has(row.employeeId))) {
      throw new ApiError(409, "The roster has changed. Review the saved attendance before trying again.");
    }
    for (const row of day.rows) {
      const entry = marked.get(row.employeeId)!;
      try {
        validateDefaultValues(definitions.get(row.employeeId)!, entry.values, row.saved === null);
      } catch (error) {
        throw new ApiError(400, row.name + " · " + (error instanceof Error ? error.message : "Check the additional fields."));
      }
    }
  }

  const result = await client.rpc("save_mobile_technical_attendance_day", {
    target_project_id: context.site.id,
    target_date: date,
    expected_revision: revision,
    target_submission_id: submissionId,
    attendance_entries: [...entries].sort((a, b) => a.employeeId.localeCompare(b.employeeId)).map(entry => ({
      employee_id: entry.employeeId,
      status: entry.status,
      notes: entry.notes,
      tracking_values: entry.values,
    })),
  });
  if (result.error) {
    if (result.error.code === "PT409") throw new ApiError(409, result.error.message || conflict);
    const status = result.error.code === "42501" ? 403 : result.error.code === "23514" ? 400 : 503;
    throw new ApiError(status, status < 500 ? operationalErrorMessage(result.error) : "Could not save attendance. Try again.");
  }
  // The write has committed. A failure reading the response is retryable with
  // the same receipt, even if the actor's access changes during the response.
  try {
    return await attendanceDay(client, context, date, submissionId);
  } catch {
    throw new ApiError(503, "Couldn’t confirm attendance just now. Retry the same draft.");
  }
}
