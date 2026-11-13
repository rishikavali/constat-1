import { describe, expect, it } from "vitest";
import type {
  CustomTrackingDefinition,
  CustomTrackingEntry,
} from "../src/lib/custom-tracking";
import { customMetricSummaries } from "../src/lib/custom-tracking";
import { createSeed } from "../src/lib/seed";
import { DEMO_PROJECT_ID } from "../src/lib/demo-sample";
import {
  Repository,
  type StorageAdapter,
  validateDatabase,
} from "../src/lib/repository";

const photo =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=";

class MemoryStorage implements StorageAdapter {
  value: string | null = null;
  read() {
    return this.value;
  }
  write(value: string) {
    this.value = value;
  }
}

function definition(
  overrides: Partial<CustomTrackingDefinition> = {},
): CustomTrackingDefinition {
  const stamp = "2026-09-19T10:00:00.000Z";
  return {
    id: "custom-hours",
    projectId: DEMO_PROJECT_ID,
    name: "Pump running hours",
    description: "Daily operating time",
    dataType: "number",
    unit: "hours",
    showOnDashboard: true,
    status: "Active",
    createdAt: stamp,
    updatedAt: stamp,
    ...overrides,
  };
}

function entry(
  overrides: Partial<CustomTrackingEntry> = {},
): CustomTrackingEntry {
  const stamp = "2026-09-19T10:00:00.000Z";
  return {
    id: "custom-entry-1",
    projectId: DEMO_PROJECT_ID,
    definitionId: "custom-hours",
    date: "2026-09-19",
    value: "6.5",
    createdAt: stamp,
    updatedAt: stamp,
    ...overrides,
  };
}

function setup() {
  const storage = new MemoryStorage();
  const repo = new Repository(storage);
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  repo.replace(createSeed(photo));
  return { repo, storage };
}

describe("Project custom tracking", () => {
  it("isolates definitions and entries by project and permits employee entry only", () => {
    const { repo } = setup();
    const original = repo.getSnapshot().projects[0];
    repo.save("projects", {
      ...original,
      id: "project-other",
      name: "Other project",
    });
    repo.save("customTrackingDefinitions", definition());
    repo.save(
      "customTrackingDefinitions",
      definition({
        id: "other-metric",
        projectId: "project-other",
        name: "Other metric",
      }),
    );
    repo.save("customTrackingEntries", entry());
    repo.save(
      "customTrackingEntries",
      entry({
        id: "other-entry",
        projectId: "project-other",
        definitionId: "other-metric",
      }),
    );

    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [DEMO_PROJECT_ID],
      trackingMetricIds: { [DEMO_PROJECT_ID]: ["custom:custom-hours"] },
    }));
    expect(
      repo.getSnapshot().customTrackingDefinitions.map((row) => row.id),
    ).toEqual(["custom-hours"]);
    expect(
      repo.getSnapshot().customTrackingEntries.map((row) => row.id),
    ).toEqual(["custom-entry-1"]);
    repo.save(
      "customTrackingEntries",
      entry({ id: "employee-entry", date: "2026-09-20" }),
    );
    expect(() =>
      repo.save(
        "customTrackingDefinitions",
        definition({ id: "employee-definition", name: "Employee definition" }),
      ),
    ).toThrow(/Super Admin/);
    expect(() =>
      repo.save(
        "customTrackingEntries",
        entry({
          id: "forbidden-entry",
          projectId: "project-other",
          definitionId: "other-metric",
        }),
      ),
    ).toThrow(/permission|access/i);
  });

  it("validates types, project references, names, and one value per date", () => {
    const { repo } = setup();
    repo.save("customTrackingDefinitions", definition());
    expect(() =>
      repo.save(
        "customTrackingDefinitions",
        definition({ id: "duplicate", name: "PUMP RUNNING HOURS" }),
      ),
    ).toThrow(/already exists/);
    expect(() =>
      repo.save(
        "customTrackingDefinitions",
        definition({
          id: "invalid-text",
          name: "Weather note",
          dataType: "text",
          unit: "hours",
          showOnDashboard: false,
        }),
      ),
    ).toThrow(/Units/);
    expect(() =>
      repo.save("customTrackingEntries", entry({ value: "not a number" })),
    ).toThrow(/valid number/);
    repo.save("customTrackingEntries", entry());
    expect(() =>
      repo.save("customTrackingEntries", entry({ id: "duplicate-date" })),
    ).toThrow(/already exists/);
    expect(() =>
      repo.save(
        "customTrackingEntries",
        entry({ id: "missing-definition", definitionId: "missing" }),
      ),
    ).toThrow(/belonging to this project/);
  });

  it("calculates selected dashboard totals without mixing dates or projects", () => {
    const { repo } = setup();
    const db = repo.getSnapshot();
    repo.save("projects", {
      ...db.projects[0],
      id: "project-other",
      name: "Other",
    });
    repo.save("customTrackingDefinitions", definition());
    repo.save(
      "customTrackingEntries",
      entry({ date: "2026-09-18", value: "4" }),
    );
    repo.save(
      "customTrackingEntries",
      entry({ id: "entry-2", date: "2026-09-19", value: "6.5" }),
    );
    repo.save(
      "customTrackingEntries",
      entry({ id: "outside", date: "2026-09-20", value: "100" }),
    );
    const summary = customMetricSummaries(
      repo.getSnapshot(),
      "project-demo",
      "2026-09-18",
      "2026-09-19",
    );
    expect(summary).toHaveLength(1);
    expect(summary[0]).toMatchObject({ count: 2, total: 10.5 });
    expect(
      customMetricSummaries(repo.getSnapshot(), "project-other", "", ""),
    ).toEqual([]);
  });

  it("deactivates definitions with history, blocks new values, and keeps corrections", () => {
    const { repo } = setup();
    repo.save("customTrackingDefinitions", definition());
    repo.save("customTrackingEntries", entry());
    expect(() =>
      repo.remove("customTrackingDefinitions", "custom-hours"),
    ).toThrow(/historical entries/);
    repo.save(
      "customTrackingDefinitions",
      definition({ status: "Inactive", showOnDashboard: false }),
    );
    expect(() =>
      repo.save(
        "customTrackingEntries",
        entry({ id: "new-entry", date: "2026-09-20" }),
      ),
    ).toThrow(/inactive/);
    repo.save("customTrackingEntries", entry({ value: "7" }));
    expect(repo.getSnapshot().customTrackingEntries[0].value).toBe("7");
    repo.save(
      "customTrackingDefinitions",
      definition({ status: "Inactive", showOnDashboard: false, unit: "days" }),
    );
    expect(repo.getSnapshot().customTrackingEntries[0].definition?.unit).toBe(
      "hours",
    );

    repo.save(
      "customTrackingDefinitions",
      definition({
        id: "unused",
        name: "Unused metric",
        showOnDashboard: false,
      }),
    );
    repo.remove("customTrackingDefinitions", "unused");
    expect(repo.getSnapshot().customTrackingDefinitions).toHaveLength(1);
  });

  it("round-trips custom data and migrates older backups with empty custom collections", () => {
    const { repo, storage } = setup();
    repo.save("customTrackingDefinitions", definition());
    repo.save("customTrackingEntries", entry());
    const exported = JSON.parse(JSON.stringify(repo.getSnapshot()));
    expect(validateDatabase(exported).customTrackingEntries).toHaveLength(1);

    const restored = new Repository(storage);
    restored.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    restored.hydrate();
    expect(restored.getSnapshot().customTrackingDefinitions[0].name).toBe(
      "Pump running hours",
    );

    const versionTwo = structuredClone(createSeed(photo)) as unknown as Record<
      string,
      unknown
    >;
    versionTwo.version = 2;
    delete versionTwo.customTrackingDefinitions;
    delete versionTwo.customTrackingEntries;
    const migrated = validateDatabase(versionTwo);
    expect(migrated.version).toBe(3);
    expect(migrated.customTrackingDefinitions).toEqual([]);
    expect(migrated.customTrackingEntries).toEqual([]);
  });
});
