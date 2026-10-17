import type { Collection } from "./models";

const DAY_MS = 24 * 60 * 60 * 1000;
export const ENTRY_LOCKED = "View only — contact your Super Admin for changes.";
export const ENTRY_WORK_DATES =
  "Employees can create entries only for today or yesterday in Asia/Kolkata.";
export const ENTRY_DATE_FIXED = "Employees cannot change an entry's work date.";
export const timedEntryCollections: readonly Collection[] = [
  "diesel",
  "attendance",
  "labour",
  "transactions",
  "storeUsage",
  "workLogs",
  "accounts",
  "issues",
  "concrete",
  "customTrackingEntries",
  "defaultTrackingEntries",
];
export type TimedEntry = {
  createdAt?: string;
  entryCreatedAt?: string | null;
  date?: string;
};
export function businessDay(now = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
function workDateStart(date?: string) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const utc = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== date) return null;
  // Asia/Kolkata uses IST (UTC+05:30), without daylight saving.
  return Date.parse(`${date}T00:00:00+05:30`);
}
export function entryDeadline(record: TimedEntry) {
  const start = workDateStart(record.date);
  return start === null ? null : start + 2 * DAY_MS;
}
export function earliestEntryDay(now: number) {
  return businessDay(now - DAY_MS);
}
export function entryWindowLocked(record: TimedEntry, now: number | null) {
  const start = workDateStart(record.date);
  const deadline = entryDeadline(record);
  return now === null || start === null || deadline === null || now < start || now >= deadline;
}
export function entryDeadlineLabel(date?: string) {
  const deadline = entryDeadline({ date });
  return deadline === null ? "" : `Editing deadline: ${new Date(deadline - 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" })} IST`;
}
export function entryTimeError(
  record: TimedEntry | undefined,
  date: string | undefined,
  now: number | null,
) {
  if (now === null) return "Checking server time. Please try again shortly.";
  if (record) {
    if (entryWindowLocked(record, now)) return ENTRY_LOCKED;
    if (date !== undefined && date !== record.date) return ENTRY_DATE_FIXED;
  } else if (entryWindowLocked({ date }, now)) return ENTRY_WORK_DATES;
  return "";
}
export function entryRuleMessage(message?: string) {
  return [ENTRY_LOCKED, ENTRY_WORK_DATES, ENTRY_DATE_FIXED].find((text) =>
    message?.includes(text),
  );
}
