import { kolkataDay } from "./dashboard-date-range";
import { inRange } from "./format";
import type { Database, TechnicalAttendance } from "./models";
import { projectVersionedEntries } from "./versioned-tracking";

export function savedAttendanceMarks(
  db: Database,
  projectId: string,
  from: string,
  to: string,
  includeConfiguredPeople = false,
) {
  const needsProjection = db.defaultTrackingEntries.some((row) =>
    row.projectId === projectId && (
      (row.metricId === "attendance" && inRange(row.date, from, to)) ||
      (includeConfiguredPeople && (row.metricId === "employees" || row.metricId === "non-technical-employees"))
    ),
  );
  const projected = needsProjection
    ? projectVersionedEntries(db, { retainAttendanceWithoutRoster: true })
    : db;
  const records = new Map<string, TechnicalAttendance>(db.attendance.map((row) => [row.id, row]));
  if (needsProjection)
    for (const row of projected.attendance) records.set(row.id, row);

  const saved = new Map<string, TechnicalAttendance>();
  for (const row of records.values()) {
    if (row.projectId !== projectId || !inRange(row.date, from, to)) continue;
    const key = `${row.date}:${row.employeeId}`;
    const previous = saved.get(key);
    if (!previous || row.updatedAt > previous.updatedAt ||
      (row.updatedAt === previous.updatedAt && row.id > previous.id))
      saved.set(key, row);
  }
  return { entries: [...saved.values()], projected };
}

export function attendancePeriodOverview(db: Database, projectId: string, from: string, to: string) {
  const { entries } = savedAttendanceMarks(db, projectId, from, to);
  const present = entries.filter((row) => row.status === "Present").length;
  const absent = entries.filter((row) => row.status === "Absent").length;
  return { present, absent, marked: entries.length };
}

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
  const { entries, projected } = savedAttendanceMarks(db, projectId, day, day, canViewRoster && day === today);
  const saved = new Map(entries.map((row) => [row.employeeId, row]));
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
