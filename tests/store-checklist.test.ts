import { describe, expect, it } from "vitest";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";
import { applicableStoreItems, storeUsageDraftChanged } from "@/lib/store-checklist";

const site = "project-demo";
const stamp = "2026-11-18T04:00:00.000Z";

describe("Stores daily checklist", () => {
  it("keeps later items off older days and preserves saved marks for inactive items", () => {
    const items = [
      { id: "old", name: "Pump", status: "Inactive", createdAt: "2026-11-01T04:00:00.000Z" },
      { id: "new", name: "Jack", status: "Active", createdAt: stamp },
    ];
    const saved = [{ id: "saved", projectId: site, storeItemId: "old", date: "2026-11-10", used: "No" as const,
      quantity: null, team: "", workArea: "", notes: "", createdAt: stamp, updatedAt: stamp }];
    expect(applicableStoreItems(items, saved, site, "2026-11-10").map(item => item.id)).toEqual(["old"]);
    expect(applicableStoreItems(items, saved, site, "2026-11-18").map(item => item.id)).toEqual(["new"]);
    expect(applicableStoreItems(items, saved, "other-site", "2026-11-10")).toEqual([]);
  });

  it("distinguishes untouched and changed marks", () => {
    expect(storeUsageDraftChanged(undefined, undefined)).toBe(false);
    expect(storeUsageDraftChanged(undefined, "No")).toBe(true);
    expect(storeUsageDraftChanged({ used: "Yes" } as Parameters<typeof storeUsageDraftChanged>[0], "Yes")).toBe(false);
    expect(storeUsageDraftChanged({ used: "Yes" } as Parameters<typeof storeUsageDraftChanged>[0], "No")).toBe(true);
  });

  it("saves partial usage with null quantity and keeps item ownership unchanged", () => {
    const repo = new Repository({ read: () => null, write: () => {} });
    repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    const db = createSeed("data:image/png;base64,test");
    const item = { ...db.storeItems[0], totalQuantity: 0 };
    repo.replace({ ...db, storeItems: [item], storeUsage: [] });
    repo.save("storeUsage", { id: "mark", projectId: site, storeItemId: item.id, date: "2026-11-18",
      used: "Yes", quantity: null, team: "", workArea: "", notes: "", createdAt: stamp, updatedAt: stamp });
    expect(repo.getSnapshot().storeUsage.map(row => [row.storeItemId, row.used, row.quantity])).toEqual([[item.id, "Yes", null]]);
    expect(repo.getSnapshot().storeItems[0].totalQuantity).toBe(0);
  });
});
