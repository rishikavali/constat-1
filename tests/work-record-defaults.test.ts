import { describe, expect, it } from "vitest";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { addMissingTrackingDefaults, missingTrackingDefaults, siteTrackingWorkspace, workspaceTrackingItems } from "@/lib/tracking-workspace";

const memory = () => { let value: string | null = null; return { read: () => value, write: (next: string) => { value = next; } }; };

function setup() {
  const repo = new Repository(memory());
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  repo.replace(createSeed("data:image/jpeg;base64,test"));
  const site = repo.getSnapshot().projects[0].id;
  return { repo, site };
}

describe("Work Log and Work Diary defaults", () => {
  it("keeps the two new defaults stable through repeated Load defaults", () => {
    const { repo, site } = setup();
    const before = siteTrackingWorkspace(repo.getSnapshot(), site);
    expect(workspaceTrackingItems(repo.getSnapshot(), site).map(item => item.id)).toEqual(expect.arrayContaining(["work-log", "daily-work-notes"]));
    const removed = { ...before, hiddenItems: [...before.hiddenItems, "work-log" as const], hiddenGroups: [...before.hiddenGroups ?? [], "Work Diary"] };
    const missing = missingTrackingDefaults(removed);
    expect(missing.restoredItems).toContain("work-log");
    expect(missing.restoredGroups).toContain("Work Diary");
    const restored = addMissingTrackingDefaults(removed);
    expect(addMissingTrackingDefaults(restored)).toEqual(restored);
    expect(restored.hiddenItems).not.toContain("work-log");
    expect(restored.hiddenGroups).not.toContain("Work Diary");
  });

  it("preserves multiple measured rows with different units and rejects a duplicate daily note", () => {
    const { repo, site } = setup();
    const stamp = new Date().toISOString();
    const work = defaultMetricConfiguration(repo.getSnapshot(), site, "work-log");
    for (const [id, quantity, unit] of [["work-a", "12.3456789", "m³"], ["work-b", "0.025", "tonnes"]]) {
      repo.save("defaultTrackingEntries", { id, projectId: site, metricId: "work-log", definition: work,
        values: { date: "2026-11-05", description: `Work ${id}`, unit, quantity, remarks: "" },
        date: "2026-11-05", createdAt: stamp, updatedAt: stamp });
    }
    const saved = repo.getSnapshot().defaultTrackingEntries.filter(row => row.metricId === "work-log");
    expect(saved.map(row => row.values.quantity)).toEqual(["12.3456789", "0.025"]);
    expect(saved.map(row => row.values.unit)).toEqual(["m³", "tonnes"]);
    const diary = defaultMetricConfiguration(repo.getSnapshot(), site, "daily-work-notes");
    const note = { id: "note-a", projectId: site, metricId: "daily-work-notes" as const, definition: diary,
      values: { date: "2026-11-05", works: "Prepared formwork\nFixed reinforcement", remarks: "" },
      date: "2026-11-05", createdAt: stamp, updatedAt: stamp };
    repo.save("defaultTrackingEntries", note);
    expect(() => repo.save("defaultTrackingEntries", { ...note, id: "note-b" })).toThrow(/daily note already exists/i);
  });
});
