import { describe, expect, it } from "vitest";
import { Repository } from "@/lib/repository";
import { createSeed } from "@/lib/seed";
import {
  customMetricSummaries,
  customEntryDefinition,
  metricParameters,
  type CustomTrackingDefinition,
  type CustomTrackingEntry,
} from "@/lib/custom-tracking";
const stamp = "2026-10-14T12:00:00Z",
  site = "project-demo";
const metric: CustomTrackingDefinition = {
  id: "fixture",
  projectId: site,
  name: "Fixture",
  description: "",
  dataType: "text",
  unit: "",
  showOnDashboard: false,
  status: "Active",
  createdAt: stamp,
  updatedAt: stamp,
  parameters: [
    {
      id: "quantity",
      name: "Quantity",
      dataType: "number",
      unit: "bags",
      required: true,
      showOnDashboard: true,
    },
    {
      id: "notes",
      name: "Notes",
      dataType: "text",
      unit: "",
      required: false,
      showOnDashboard: false,
    },
  ],
};
const entry = (
  id: string,
  values: Record<string, string>,
): CustomTrackingEntry => ({
  id,
  projectId: site,
  definitionId: metric.id,
  date: "2026-10-14",
  value: "",
  values,
  createdAt: stamp,
  updatedAt: stamp,
});
function setup() {
  let raw: string | null = null;
  const repo = new Repository({
    read: () => raw,
    write: (value) => {
      raw = value;
    },
  });
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  const db = createSeed("data:image/jpeg;base64,test");
  db.projects.push({ ...db.projects[0], id: "other-site" });
  repo.replace(db);
  repo.saveTrackingMetric(metric, "Materials");
  return repo;
}
const current = (repo: Repository) =>
  repo.getSnapshot().customTrackingDefinitions.find((d) => d.id === metric.id)!;
describe("versioned user-created metrics", () => {
  it("versions type, order and required edits while old records keep their original form and validation", () => {
    const repo = setup();
    repo.save("customTrackingEntries", entry("old", { quantity: "0" }));
    const old = repo.getSnapshot().customTrackingEntries[0];
    repo.saveTrackingMetric(
      {
        ...current(repo),
        parameters: [
          { ...metric.parameters![1], required: true },
          {
            ...metric.parameters![0],
            dataType: "text",
            unit: "",
            showOnDashboard: false,
          },
        ],
      },
      "Accounts",
    );
    expect(current(repo).version).toBe(2);
    expect(
      metricParameters(customEntryDefinition(old, current(repo))).map(
        (p) => p.id,
      ),
    ).toEqual(["quantity", "notes"]);
    repo.save("customTrackingEntries", { ...old, values: { quantity: "2" } });
    expect(() =>
      repo.save(
        "customTrackingEntries",
        entry("missing", { quantity: "Text" }),
      ),
    ).toThrow(/Notes is required/);
    repo.save(
      "customTrackingEntries",
      entry("new", { notes: "Now required", quantity: "Many" }),
    );
    expect(
      repo.getSnapshot().customTrackingEntries[1].definition?.version,
    ).toBe(2);
    repo.reload();
    expect(current(repo).version).toBe(2);
    expect(repo.getSnapshot().customTrackingEntries[0].values?.quantity).toBe(
      "2",
    );
  });
  it("keeps bags and kilograms separate and treats zero as a record rather than missing data", () => {
    const repo = setup();
    repo.save("customTrackingEntries", entry("bags", { quantity: "20" }));
    repo.saveTrackingMetric(
      {
        ...current(repo),
        parameters: metric.parameters!.map((p) =>
          p.id === "quantity" ? { ...p, unit: "kg" } : p,
        ),
      },
      "Materials",
    );
    repo.save("customTrackingEntries", entry("kg", { quantity: "0" }));
    const totals = customMetricSummaries(
      repo.getSnapshot(),
      site,
      "2026-10-14",
      "2026-10-14",
    );
    expect(totals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ unit: "bags", total: 20, count: 1 }),
        expect.objectContaining({ unit: "kg", total: 0, count: 1 }),
      ]),
    );
    expect(
      customMetricSummaries(
        repo.getSnapshot(),
        site,
        "2026-10-15",
        "2026-10-15",
      ).every((t) => t.count === 0),
    ).toBe(true);
  });
  it("preserves removed fields in historical records and edits yes/no and date using the original type", () => {
    const repo = setup();
    repo.saveTrackingMetric(
      {
        ...current(repo),
        parameters: [
          {
            id: "ready",
            name: "Ready",
            dataType: "yes_no",
            unit: "",
            required: true,
            showOnDashboard: false,
          },
          {
            id: "day",
            name: "Day",
            dataType: "date",
            unit: "",
            required: false,
            showOnDashboard: false,
          },
        ],
      },
      "Materials",
    );
    repo.save(
      "customTrackingEntries",
      entry("old", { ready: "No", day: "2026-10-14" }),
    );
    const old = repo.getSnapshot().customTrackingEntries[0];
    repo.saveTrackingMetric(
      {
        ...current(repo),
        parameters: [
          {
            id: "ready",
            name: "Description",
            dataType: "text",
            unit: "",
            required: false,
            showOnDashboard: false,
          },
        ],
      },
      "Materials",
    );
    repo.save("customTrackingEntries", {
      ...old,
      values: { ready: "Yes", day: "2026-10-15" },
    });
    expect(() =>
      repo.save("customTrackingEntries", {
        ...old,
        values: { ready: "Text", day: "2026-10-15" },
      }),
    ).toThrow(/Yes or No/);
    expect(
      repo.getSnapshot().customTrackingEntries[0].definition?.parameters,
    ).toEqual(old.definition?.parameters);
  });
  it("rejects snapshot grafts and stale new forms", () => {
    const repo = setup();
    repo.save("customTrackingEntries", entry("old", { quantity: "1" }));
    const old = repo.getSnapshot().customTrackingEntries[0],
      original = current(repo).configurationVersions![0];
    repo.saveTrackingMetric(
      {
        ...current(repo),
        parameters: metric.parameters!.map((p) => ({ ...p, required: false })),
      },
      "Materials",
    );
    expect(() =>
      repo.save("customTrackingEntries", {
        ...old,
        definition: current(repo).configurationVersions!.at(-1),
      }),
    ).toThrow(/Historical/);
    expect(() =>
      repo.save("customTrackingEntries", {
        ...entry("stale", { quantity: "2" }),
        definition: original,
      }),
    ).toThrow(/configuration changed/);
  });
  it("preserves legacy typed values and does not reinterpret them after expansion", () => {
    const repo = setup();
    repo.save("customTrackingDefinitions", {
      ...metric,
      parameters: undefined,
      dataType: "number",
      unit: "hours",
      showOnDashboard: true,
    });
    repo.save("customTrackingEntries", {
      ...entry("legacy", {}),
      values: undefined,
      value: "6.5",
    });
    const old = repo.getSnapshot().customTrackingEntries[0];
    repo.saveTrackingMetric(
      {
        ...current(repo),
        parameters: [
          {
            id: "value",
            name: "Status",
            dataType: "text",
            unit: "",
            required: true,
            showOnDashboard: false,
          },
          {
            id: "notes",
            name: "Notes",
            dataType: "text",
            unit: "",
            required: true,
            showOnDashboard: false,
          },
        ],
      },
      "Materials",
    );
    repo.save("customTrackingEntries", { ...old, value: "7.5" });
    expect(repo.getSnapshot().customTrackingEntries[0]).toMatchObject({
      value: "7.5",
      definition: { dataType: "number", unit: "hours" },
    });
  });
  it("isolates site settings and enforces owner-only configuration and assigned employee entries", () => {
    const repo = setup();
    repo.saveTrackingMetric(
      { ...metric, id: "other", projectId: "other-site" },
      "Machinery",
    );
    repo.saveTrackingMetric(
      {
        ...current(repo),
        parameters: metric.parameters!.map((p) => ({ ...p, required: false })),
      },
      "Accounts",
    );
    expect(
      repo.getSnapshot().customTrackingDefinitions.find((d) => d.id === "other")
        ?.version,
    ).toBe(1);
    expect(() =>
      repo.saveTrackingMetric(
        { ...current(repo), projectId: "other-site" },
        "Materials",
      ),
    ).toThrow(/another site/);
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [site],
      allProjects: false,
      trackingViewMetricIds: { [site]: [`custom:${metric.id}`] },
    }));
    expect(() => repo.saveTrackingMetric(current(repo), "Materials")).toThrow(
      /Super Admin/,
    );
    const employeeEntry = entry("employee", { quantity: "0" });
    expect(() => repo.save("customTrackingEntries", employeeEntry)).toThrow(/permission/);
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [site],
      trackingMetricIds: { [site]: [`custom:${metric.id}`] },
    }));
    repo.save("customTrackingEntries", employeeEntry);
    expect(repo.getSnapshot().customTrackingEntries).toContainEqual(expect.objectContaining({ id: employeeEntry.id, values: { quantity: "0" } }));
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [site],
      trackingMetricIds: { "other-site": ["custom:other"] },
    }));
    expect(() =>
      repo.save("customTrackingEntries", {
        ...entry("outside", { quantity: "0" }),
        projectId: "other-site",
        definitionId: "other",
      }),
    ).toThrow(/access to this construction site/);
  });
  it("baselines legacy records with absent required parameters without making their omission mandatory", () => {
    const repo = setup();
    const db = repo.getSnapshot();
    db.customTrackingEntries = [entry("legacy", { quantity: "1" })];
    db.customTrackingDefinitions = [
      {
        ...metric,
        parameters: metric.parameters!.map((p) => ({ ...p, required: true })),
      },
    ];
    repo.replace(db);
    repo.saveTrackingMetric(
      {
        ...current(repo),
        parameters: metric.parameters!.map((p) => ({
          ...p,
          unit: p.id === "quantity" ? "kg" : p.unit,
        })),
      },
      "Materials",
    );
    const old = repo.getSnapshot().customTrackingEntries[0];
    expect(
      old.definition?.parameters?.find((p) => p.id === "notes")?.required,
    ).toBe(false);
    repo.save("customTrackingEntries", { ...old, values: { quantity: "2" } });
    expect(repo.getSnapshot().customTrackingEntries[0].values).toEqual({
      quantity: "2",
    });
  });
});
