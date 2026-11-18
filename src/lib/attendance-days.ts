import { inRange } from "./format";
import type { TechnicalAttendance } from "./models";
import { employeeTypeOf, type TechnicalEmployee } from "./models";

export type AttendanceDay = {
  id: string;
  date: string;
  present: number;
  absent: number;
  entries: TechnicalAttendance[];
};

export function attendanceDays(
  records: TechnicalAttendance[],
  projectId: string,
  from: string,
  to: string,
  outsideBoundary = false,
): AttendanceDay[] {
  if (outsideBoundary) return [];
  const days = new Map<string, AttendanceDay>();
  for (const entry of records) {
    if (entry.projectId !== projectId || !inRange(entry.date, from, to)) continue;
    const day = days.get(entry.date) ?? {
      id: entry.date,
      date: entry.date,
      present: 0,
      absent: 0,
      entries: [],
    };
    const previous = day.entries.findIndex(row => row.employeeId === entry.employeeId);
    if (previous < 0) day.entries.push(entry);
    else if (day.entries[previous].updatedAt <= entry.updatedAt) day.entries[previous] = entry;
    days.set(entry.date, day);
  }
  for (const day of days.values()) {
    day.present = day.entries.filter(entry => entry.status === "Present").length;
    day.absent = day.entries.filter(entry => entry.status === "Absent").length;
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

type AttendanceGroup = { present: number; absent: number; notMarked: number | null };
export function attendanceDayGroups(
  day: AttendanceDay,
  people: Pick<TechnicalEmployee, "id" | "employeeType" | "status">[],
  rosterKnown: boolean,
): { technical: AttendanceGroup; nonTechnical: AttendanceGroup; unknown: AttendanceGroup } {
  const byId = new Map(people.map(person => [person.id, person]));
  const technical: AttendanceGroup = { present: 0, absent: 0, notMarked: rosterKnown ? 0 : null };
  const nonTechnical: AttendanceGroup = { present: 0, absent: 0, notMarked: rosterKnown ? 0 : null };
  const unknown: AttendanceGroup = { present: 0, absent: 0, notMarked: null };
  for (const entry of day.entries) {
    const person = byId.get(entry.employeeId);
    const group = !person ? unknown : employeeTypeOf(person) === "Technical" ? technical : nonTechnical;
    group[entry.status === "Present" ? "present" : "absent"]++;
  }
  if (rosterKnown) {
    const marked = new Set(day.entries.map(entry => entry.employeeId));
    for (const person of people) {
      if (person.status !== "Active" || marked.has(person.id)) continue;
      const group = employeeTypeOf(person) === "Technical" ? technical : nonTechnical;
      group.notMarked!++;
    }
  }
  return { technical, nonTechnical, unknown };
}
