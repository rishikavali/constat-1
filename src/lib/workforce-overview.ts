import { savedAttendanceMarks } from "./attendance-overview";
import { inRange } from "./format";
import { employeeTypeOf, type Database, type TechnicalEmployee } from "./models";
import { projectVersionedEntries } from "./versioned-tracking";

type Person = Pick<TechnicalEmployee, "id" | "name" | "employeeType" | "status"> &
  Partial<Pick<TechnicalEmployee, "designation">>;

export function workforceAttendanceRows(db: Database, site: string, from: string, to: string, people: Person[]) {
  const { entries } = savedAttendanceMarks(db, site, from, to);
  const byId = new Map<string, { present: number; absent: number }>();
  for (const entry of entries) {
    const counts = byId.get(entry.employeeId) ?? { present: 0, absent: 0 };
    counts[entry.status === "Present" ? "present" : "absent"]++;
    byId.set(entry.employeeId, counts);
  }
  const roster = [...new Map(people.map(person => [person.id, person])).values()]
    .filter(person => person.status === "Active" || byId.has(person.id))
    .map(person => ({ ...person, ...(byId.get(person.id) ?? { present: 0, absent: 0 }) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const known = new Set(roster.map(person => person.id));
  const unknown = [...byId.entries()].filter(([id]) => !known.has(id))
    .map(([id, counts]) => ({ id, name: "Employee details unavailable", designation: "", ...counts }));
  return {
    technical: roster.filter(person => employeeTypeOf(person) === "Technical"),
    nonTechnical: roster.filter(person => employeeTypeOf(person) === "Non-Technical"),
    unknown,
  };
}

export function workforceLabourDays(db: Database, site: string, from: string, to: string) {
  const records = new Map(projectVersionedEntries(db).labour.map(row => [row.id, row]));
  const days = new Map<string, number>();
  for (const row of records.values()) {
    if (row.projectId !== site || !inRange(row.date, from, to)) continue;
    days.set(row.date, (days.get(row.date) ?? 0) + row.count);
  }
  const rows = [...days.entries()].map(([date, count]) => ({ id: date, date, count }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return { rows, total, recordedDays: rows.length, average: rows.length ? total / rows.length : null };
}
