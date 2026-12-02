import { inRange } from "./format";
import type { AccountEntry } from "./operations-models";
import { hasRecordedDate } from "./versioned-tracking";

export function expensesInPeriod(entries: readonly AccountEntry[], projectId: string, from = "", to = "") {
  return entries.filter(entry => entry.projectId === projectId && entry.type === "Expense" &&
    hasRecordedDate(entry) && inRange(entry.date, from, to))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}
