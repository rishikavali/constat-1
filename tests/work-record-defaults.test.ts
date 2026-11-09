import { describe, expect, it } from "vitest";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { addMissingTrackingDefaults, correctWorkDiaryHierarchy, missingTrackingDefaults, siteTrackingWorkspace, workspaceTrackingGroups, workspaceTrackingItems, type TrackingWorkspace } from "@/lib/tracking-workspace";
import { draftsFor, sheetsFor } from "@/components/work-records";

const memory = () => { let value: string | null = null; return { read: () => value, write: (next: string) => { value = next; } }; };

function setup() {
  const repo = new Repository(memory());
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  repo.replace(createSeed("data:image/jpeg;base64,test"));
  const site = repo.getSnapshot().projects[0].id;
  return { repo, site };
}

describe("Work Log and Work Diary defaults", () => {
  it("renames the default group and BOQ child without changing IDs, history, or custom names", () => {
    const { repo, site } = setup();
    const before = siteTrackingWorkspace(repo.getSnapshot(), site);
    const beforeEntries = structuredClone(repo.getSnapshot().defaultTrackingEntries);
    const boqConfig = defaultMetricConfiguration(repo.getSnapshot(), site, "work-log");
    const old: TrackingWorkspace = { ...before,
      defaultGroupOverrides: [{ id: "Daily Work", name: "Daily Work", description: "" }],
      defaultMetricOverrides: [{ ...boqConfig, name: "Work Log" }],
    };
    const renamed = correctWorkDiaryHierarchy(old);
    expect(renamed.defaultGroupOverrides?.[0]).toMatchObject({ id: "Daily Work", name: "Work Log" });
    expect(renamed.defaultMetricOverrides?.[0]).toMatchObject({ id: "work-log", name: "Work Sheet" });
    expect(correctWorkDiaryHierarchy(renamed)).toEqual(renamed);
    expect(repo.getSnapshot().defaultTrackingEntries).toEqual(beforeEntries);
    const customized = correctWorkDiaryHierarchy({ ...old,
      defaultGroupOverrides: [{ id: "Daily Work", name: "Site progress", description: "" }],
      defaultMetricOverrides: [{ ...boqConfig, name: "Measured work" }],
    });
    expect(customized.defaultGroupOverrides?.[0].name).toBe("Site progress");
    expect(customized.defaultMetricOverrides?.[0].name).toBe("Measured work");
  });
  it("moves the existing diary metric without replacing its ID or reviving removed custom content", () => {
    const { repo, site } = setup();
    const before = siteTrackingWorkspace(repo.getSnapshot(), site);
    const old = { ...before, defaultMetricOverrides: [{
      ...defaultMetricConfiguration(repo.getSnapshot(), site, "daily-work-notes"),
      name: "Daily Work Notes", group: "Work Diary",
    }], hiddenGroups: [...before.hiddenGroups ?? [], "Work Diary"],
      customItems: [{definitionId:"custom-id",group:"Work Diary",hidden:true}] };
    const moved = correctWorkDiaryHierarchy(old);
    expect(moved.defaultMetricOverrides?.[0]).toMatchObject({ id: "daily-work-notes", name: "Work Diary", group: "Daily Work" });
    expect(moved.hiddenItems).toContain("daily-work-notes");
    expect(moved.customItems).toEqual(old.customItems);
    expect(moved.hiddenGroups).toContain("Work Diary");
    expect(workspaceTrackingGroups(moved).some(group => group.id === "Work Diary")).toBe(true);
    expect(correctWorkDiaryHierarchy(moved)).toEqual(moved);
  });

  it("keeps the two new defaults stable through repeated Load defaults", () => {
    const { repo, site } = setup();
    const before = siteTrackingWorkspace(repo.getSnapshot(), site);
    expect(workspaceTrackingItems(repo.getSnapshot(), site).map(item => item.id)).toEqual(expect.arrayContaining(["work-log", "daily-work-notes"]));
    const removed = { ...before, hiddenItems: [...before.hiddenItems, "work-log" as const], hiddenGroups: [...before.hiddenGroups ?? [], "Work Diary"] };
    const missing = missingTrackingDefaults(removed);
    expect(missing.restoredItems).toContain("work-log");
    expect(missing.restoredItems).toContain("daily-work-notes");
    expect(missing.restoredGroups).not.toContain("Work Diary");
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
    const sheets = sheetsFor(saved);
    expect(sheets).toHaveLength(1);
    expect(sheets[0].lines).toHaveLength(2);
    const draft = draftsFor("2026-11-05", saved, [
      { id: "fresh-type", projectId: site, description: "PCC below footing", unit: "m³", sortOrder: 0, active: true },
      { id: "inactive-type", projectId: site, description: "Past work", unit: "numbers", sortOrder: 1, active: false },
    ]);
    expect(draft.map(row => row.values.quantity)).toEqual(["12.3456789", "0.025", ""]);
    expect(draft[2].values.unit).toBe("m³");
    expect(draft.some(row => row.values.description === "Past work")).toBe(false);
    draft[2].values.quantity = "0";
    expect(draft.filter(row => row.values.quantity !== "")).toHaveLength(3);
    const diary = defaultMetricConfiguration(repo.getSnapshot(), site, "daily-work-notes");
    const note = { id: "note-a", projectId: site, metricId: "daily-work-notes" as const, definition: diary,
      values: { date: "2026-11-05", works: "Prepared formwork\nFixed reinforcement", remarks: "" },
      date: "2026-11-05", createdAt: stamp, updatedAt: stamp };
    repo.save("defaultTrackingEntries", note);
    expect(() => repo.save("defaultTrackingEntries", { ...note, id: "note-b" })).toThrow(/daily note already exists/i);
  });
});
