import type { TechnicalAttendance } from "@/lib/models";
import type { createClient } from "./client";
import type { Database } from "./database.types";
import { attendanceFromRow, operationalErrorMessage, versionedEntryFromRow } from "./operations";

type Client = ReturnType<typeof createClient>;
type Tables = Database["public"]["Tables"];
type SavedDay = {
  revision: string;
  submissionApplied: boolean;
  legacy: Tables["technical_attendance"]["Row"][];
  configured: Tables["default_tracking_entries"]["Row"][];
};

export type AttendanceMarkInput = Pick<TechnicalAttendance, "employeeId" | "status" | "trackingValues"> & { notes: string };
export type AttendanceSubmission = { revision: string; id: string; retry: boolean };

export class AttendanceDayRequestError extends Error {
  constructor(error: { code: string; message: string }, readonly status: number) {
    super(operationalErrorMessage(error));
  }

  get rejected() {
    return this.status >= 400 && this.status < 500 && this.status !== 408 && this.status !== 429;
  }
}

export async function readAttendanceDay(client: Client, projectId: string, date: string, submissionId?: string) {
  const result = await client.rpc("read_technical_attendance_day", {
    target_project_id: projectId,
    target_date: date,
    target_submission_id: submissionId,
  });
  if (result.error) throw new AttendanceDayRequestError(result.error, result.status);
  const saved = result.data as unknown as SavedDay;
  if (!saved?.revision) throw new Error("The attendance day could not be loaded. Try again.");
  return {
    projectId,
    date,
    revision: saved.revision,
    submissionApplied: saved.submissionApplied,
    entries: saved.legacy.map(attendanceFromRow),
    configured: saved.configured.map(versionedEntryFromRow),
  };
}

export async function saveCloudAttendanceDay(
  client: Client,
  projectId: string,
  date: string,
  entries: AttendanceMarkInput[],
  submission: AttendanceSubmission,
) {
  if (submission.retry && (await readAttendanceDay(client, projectId, date, submission.id)).submissionApplied) return;
  const result = await client.rpc("save_web_technical_attendance_day", {
    target_project_id: projectId,
    target_date: date,
    expected_revision: submission.revision,
    target_submission_id: submission.id,
    attendance_entries: entries.map(entry => ({
      employee_id: entry.employeeId,
      status: entry.status.toLowerCase(),
      notes: entry.notes,
      ...(entry.trackingValues ? { tracking_values: entry.trackingValues } : {}),
    })),
  });
  if (result.error) throw new AttendanceDayRequestError(result.error, result.status);
}

export async function clearCloudAttendanceDay(
  client: Client, projectId: string, date: string, submission: AttendanceSubmission,
) {
  if (submission.retry && (await readAttendanceDay(client, projectId, date, submission.id)).submissionApplied) return;
  const result = await client.rpc("clear_technical_attendance_day", {
    target_project_id: projectId,
    target_date: date,
    expected_revision: submission.revision,
    target_submission_id: submission.id,
  });
  if (result.error) throw new AttendanceDayRequestError(result.error, result.status);
}
