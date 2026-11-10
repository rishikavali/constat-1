import { kolkataDay } from "./dashboard-date-range";
import type { Database, TechnicalAttendance } from "./models";
import { projectVersionedEntries } from "./versioned-tracking";

export function attendanceDayOverview(
  db: Database,
  projectId: string,
  day: string,
  canViewRoster: boolean,
  today = kolkataDay(),
) {
  const configuredPeople = db.defaultTrackingEntries.filter((row) =>
    row.projectId === projectId &&
    (row.metricId === "employees" || row.metricId === "non-technical-employees"),
  );
  const hasConfiguredAttendance = db.defaultTrackingEntries.some((row) =>
    row.projectId === projectId && row.metricId === "attendance" && row.date === day,
  );
  const projected = hasConfiguredAttendance || (canViewRoster && day === today && configuredPeople.length)
    ? projectVersionedEntries(db, { retainAttendanceWithoutRoster: true })
    : db;
  const saved = new Map<string, TechnicalAttendance>();
  const records = new Map<string, TechnicalAttendance>(
    db.attendance.map((row) => [row.id, row]),
  );
  if (hasConfiguredAttendance)
    for (const row of projected.attendance) records.set(row.id, row);
  for (const row of records.values()) {
    if (row.projectId !== projectId || row.date !== day) continue;
    const previous = saved.get(row.employeeId);
    if (!previous || row.updatedAt > previous.updatedAt ||
      (row.updatedAt === previous.updatedAt && row.id > previous.id))
      saved.set(row.employeeId, row);
  }
  const entries = [...saved.values()];
  const present = entries.filter((row) => row.status === "Present").length;
  const absent = entries.filter((row) => row.status === "Absent").length;

  // Employee status has no historical snapshot. Today's full, visible roster
  // can establish eligibility; older dates and partial rosters cannot.
  if (!canViewRoster || day !== today)
    return { present, absent, marked: saved.size, eligible: null, notMarked: null };

  const people = projected.employees.filter((row) => row.projectId === projectId);
  const knownIds = new Set(people.map((row) => row.id));
  if (entries.some((row) => !knownIds.has(row.employeeId)) ||
    configuredPeople.some((row) => !knownIds.has(row.id)))
    return { present, absent, marked: saved.size, eligible: null, notMarked: null };

  // A person marked earlier today remains part of the day's roster even if
  // their current employee status has since changed to Inactive.
  const eligibleIds = new Set(people.filter((row) => row.status === "Active").map((row) => row.id));
  for (const employeeId of saved.keys()) eligibleIds.add(employeeId);
  return {
    present,
    absent,
    marked: saved.size,
    eligible: eligibleIds.size,
    notMarked: eligibleIds.size - saved.size,
  };
}
