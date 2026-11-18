import type { StoreUsage } from "./operations-models";

export type ChecklistItem = { id: string; name: string; status: string; createdAt: string };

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
