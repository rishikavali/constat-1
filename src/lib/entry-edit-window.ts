import type { Collection } from "./models";

export const ENTRY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const ENTRY_LOCKED = "Locked — contact your Super Admin to make changes";
export const ENTRY_TODAY_ONLY =
  "Employees can create entries only for today in Asia/Kolkata.";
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
export function entryDeadline(record: TimedEntry, demo = false) {
  const created = Date.parse(
    demo ? (record.createdAt ?? "") : (record.entryCreatedAt ?? ""),
  );
  return Number.isFinite(created) ? created + ENTRY_WINDOW_MS : null;
}
export function entryWindowLocked(
  record: TimedEntry,
  now: number | null,
  demo = false,
) {
  const deadline = entryDeadline(record, demo);
  return (
    now === null ||
    deadline === null ||
    now >= deadline ||
    now < deadline - ENTRY_WINDOW_MS
  );
}
export function entryTimeError(
  record: TimedEntry | undefined,
  date: string | undefined,
  now: number | null,
  demo = false,
) {
  if (now === null) return "Checking server time. Please try again shortly.";
  if (record) {
    if (entryWindowLocked(record, now, demo)) return ENTRY_LOCKED;
    if (date !== undefined && date !== record.date) return ENTRY_DATE_FIXED;
  } else if (date !== businessDay(now)) return ENTRY_TODAY_ONLY;
  return "";
}
export function entryRuleMessage(message?: string) {
  return [ENTRY_LOCKED, ENTRY_TODAY_ONLY, ENTRY_DATE_FIXED].find((text) =>
    message?.includes(text),
  );
}
