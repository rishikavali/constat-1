import { inRange } from "./format";
import type { TechnicalAttendance } from "./models";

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
    day.entries.push(entry);
    if (entry.status === "Present") day.present += 1;
    if (entry.status === "Absent") day.absent += 1;
    days.set(entry.date, day);
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}
