import type { StoreUsage } from "./operations-models";
import type { Database } from "./models";
import { projectVersionedEntries } from "./versioned-tracking";

export type ChecklistItem = { id: string; name: string; status: string; createdAt: string };

export function savedStoreUsage(db: Database, projectId: string) {
  const records = projectVersionedEntries(db).storeUsage
    .filter(row => row.projectId === projectId)
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  const byItemDay = new Map<string, StoreUsage>();
  for (const row of records) {
    const key = `${row.storeItemId}:${row.date}`;
    if (!byItemDay.has(key)) byItemDay.set(key, row);
  }
  return [...byItemDay.values()];
}

// A later addition is not an unmarked item on an earlier day. Saved marks
// remain visible even if an item was subsequently made inactive.
export function applicableStoreItems(items: ChecklistItem[], records: StoreUsage[], site: string, date: string) {
  const marked = new Set(records.filter(row => row.projectId === site && row.date === date)
    .map(row => row.storeItemId));
  return items.filter(item => {
    const created = new Date(item.createdAt);
    const createdDay = Number.isNaN(created.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(created);
    return marked.has(item.id) || item.status === "Active" && !!createdDay && createdDay <= date;
  }).toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function storeUsageDraftChanged(saved: StoreUsage | undefined, draft: "Yes" | "No" | undefined) {
  return draft !== undefined && draft !== (saved?.used ?? undefined);
}
