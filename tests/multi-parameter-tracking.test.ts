import { describe, expect, it } from "vitest";
import { Repository, validateDatabase } from "../src/lib/repository";
import { createSeed } from "../src/lib/seed";
import {
  customMetricSummaries,
  customTrackingDefinitionSchema,
  metricParameters,
  type CustomTrackingDefinition,
  type CustomTrackingEntry,
} from "../src/lib/custom-tracking";
import {
  loadTrackingDefaults,
  siteTrackingWorkspace,
  workspaceTrackingItems,
} from "../src/lib/tracking-workspace";
import {
  customDefinitionFromRow,
  customEntryFromRow,
} from "../src/lib/supabase/operations";
const stamp = "2026-10-12T10:00:00.000Z";
const definition: CustomTrackingDefinition = {
  id: "blasting",
  projectId: "project-demo",
  name: "Blasting",
  description: "",
  dataType: "text",
  unit: "",
  showOnDashboard: false,
  status: "Active",
  createdAt: stamp,
  updatedAt: stamp,
  parameters: [
    {
      id: "location",
      name: "Location",
      dataType: "text",
      unit: "",
      required: true,
      showOnDashboard: false,
    },
    {
      id: "holes",
      name: "Holes drilled",
      dataType: "number",
      unit: "holes",
      required: true,
      showOnDashboard: true,
    },
    {
      id: "approved",
      name: "Approved",
      dataType: "yes_no",
      unit: "",
      required: true,
      showOnDashboard: false,
    },
    {
      id: "date",
      name: "Blast date",
      dataType: "date",
      unit: "",
      required: true,
      showOnDashboard: false,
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
const entry: CustomTrackingEntry = {
  id: "record-1",
  projectId: "project-demo",
  definitionId: "blasting",
  date: "2026-10-12",
  value: "",
  values: { location: "North", holes: "0", approved: "No", date: "2026-10-12" },
  createdAt: stamp,
  updatedAt: stamp,
};
function setup() {
  let stored: string | null = null;
  const repo = new Repository({
    read: () => stored,
    write: (value) => {
      stored = value;
    },
  });
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  repo.replace(createSeed("data:image/png;base64,test"));
  return repo;
}
describe("multi-parameter sidebar metrics", () => {
  it("atomically adds one metric and its placement, including after repeated configuration", () => {
    const repo = setup();
    repo.saveTrackingMetric(definition, "Site Operations");
    repo.saveTrackingMetric(definition, "Machinery");
    expect(repo.getSnapshot().customTrackingDefinitions).toHaveLength(1);
    expect(
      siteTrackingWorkspace(repo.getSnapshot(), "project-demo").customItems,
    ).toEqual([
      { definitionId: "blasting", group: "Machinery", hidden: false },
    ]);
    expect(
      workspaceTrackingItems(repo.getSnapshot(), "project-demo").at(-1)?.href,
    ).toBe("/custom-tracking/blasting");
    const before = repo.getSnapshot();
    expect(() =>
      repo.saveTrackingMetric({ ...definition, id: "duplicate" }, "Materials"),
    ).toThrow(/already exists/);
    expect(repo.getSnapshot()).toBe(before);
  });
  it("validates several required and optional types, preserving zero and No", () => {
    const repo = setup();
    repo.saveTrackingMetric(definition, "Site Operations");
    repo.save("customTrackingEntries", entry);
    expect(repo.getSnapshot().customTrackingEntries[0].values).toEqual(
      entry.values,
    );
    for (const values of [
      { ...entry.values, location: "" },
      { ...entry.values, holes: "NaN" },
      { ...entry.values, holes: "0xFF" },
      { ...entry.values, approved: "false" },
      { ...entry.values, date: "2026-02-30" },
      { ...entry.values, unknown: "anything" },
    ])
      expect(() =>
        repo.save("customTrackingEntries", { ...entry, values }),
      ).toThrow();
    repo.save("customTrackingEntries", {
      ...entry,
      id: "record-2",
      values: { ...entry.values, holes: "2", notes: "Second location" },
    });
    expect(repo.getSnapshot().customTrackingEntries).toHaveLength(2);
  });
  it("hides and restores without losing parameters, placement or records; defaults remain idempotent", () => {
    const repo = setup();
    repo.saveTrackingMetric(definition, "Materials");
    repo.save("customTrackingEntries", entry);
    const settings = siteTrackingWorkspace(repo.getSnapshot(), "project-demo");
    repo.save("trackingWorkspaces", {
      ...settings,
      customItems: [
        { definitionId: "blasting", group: "Materials", hidden: true },
      ],
    });
    expect(
      workspaceTrackingItems(repo.getSnapshot(), "project-demo").some(
        (row) => row.id === "custom:blasting",
      ),
    ).toBe(false);
    repo.saveTrackingMetric(
      { ...definition, name: "Site blasting" },
      "Materials",
    );
    expect(
      siteTrackingWorkspace(repo.getSnapshot(), "project-demo").customItems[0]
        .hidden,
    ).toBe(true);
    repo.save("trackingWorkspaces", settings);
    repo.save("trackingWorkspaces", loadTrackingDefaults(settings));
    repo.save("trackingWorkspaces", loadTrackingDefaults(settings));
    expect(repo.getSnapshot().customTrackingEntries).toMatchObject([entry]);
    expect(
      workspaceTrackingItems(repo.getSnapshot(), "project-demo").at(-1)?.group,
    ).toBe("Materials");
    expect(workspaceTrackingItems(repo.getSnapshot(), "other")).toHaveLength(
      16,
    );
  });
  it("keeps legacy values while versioning parameter changes", () => {
    const repo = setup();
    const legacy = {
      ...definition,
      parameters: undefined,
      dataType: "number" as const,
      unit: "kg",
      showOnDashboard: true,
    };
    repo.save("customTrackingDefinitions", legacy);
    repo.save("customTrackingEntries", {
      ...entry,
      values: undefined,
      value: "0",
    });
    const expanded = {
      ...legacy,
      parameters: [...metricParameters(legacy), definition.parameters![0]],
    };
    repo.saveTrackingMetric(expanded, "Site Operations");
    expect(
      validateDatabase(repo.getSnapshot()).customTrackingEntries[0].value,
    ).toBe("0");
    expect(
      customMetricSummaries(repo.getSnapshot(), "project-demo", "", "")[0],
    ).toMatchObject({ count: 1, total: 0 });
    for (const parameters of [
      expanded.parameters.slice(1),
      [{ ...expanded.parameters[0], unit: "L" }, expanded.parameters[1]],
      [
        {
          ...expanded.parameters[0],
          dataType: "text" as const,
          unit: "",
          showOnDashboard: false,
        },
        expanded.parameters[1],
      ],
    ])
      repo.saveTrackingMetric({ ...expanded, parameters }, "Site Operations");
    repo.save("customTrackingEntries", {
      ...entry,
      values: { value: "4" },
    });
    expect(repo.getSnapshot().customTrackingEntries[0].values?.value).toBe("4");
  });
  it("isolates sites, restricts configuration to owners, and permits assigned employee records", () => {
    const repo = setup();
    repo.saveTrackingMetric(definition, "Site Operations");
    repo.save("projects", {
      ...repo.getSnapshot().projects[0],
      id: "other",
      name: "Other",
    });
    expect(() =>
      repo.saveTrackingMetric(
        { ...definition, projectId: "other" },
        "Materials",
      ),
    ).toThrow(/another site/);
    repo.saveTrackingMetric({ ...definition, id: "other-blasting", projectId: "other" }, "Site Operations");
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: ["project-demo"],
      allProjects: false,
    }));
    expect(() => repo.saveTrackingMetric(definition, "Materials")).toThrow(
      /Super Admin/,
    );
    expect(() => repo.save("customTrackingEntries", entry)).toThrow(/permission/);
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [definition.projectId],
      trackingMetricIds: { [definition.projectId]: [`custom:${definition.id}`] },
    }));
    repo.save("customTrackingEntries", entry);
    expect(repo.getSnapshot().customTrackingEntries).toContainEqual(expect.objectContaining({ id: entry.id }));
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [definition.projectId],
      trackingMetricIds: { other: ["custom:other-blasting"] },
    }));
    expect(() =>
      repo.save("customTrackingEntries", {
        ...entry,
        id: "outside",
        projectId: "other",
        definitionId: "other-blasting",
      }),
    ).toThrow(/access to this construction site/);
  });
  it("totals only selected numeric parameters and non-missing values in the dashboard date range", () => {
    const repo = setup();
    repo.saveTrackingMetric(
      {
        ...definition,
        parameters: definition.parameters!.map((p) =>
          p.id === "holes" ? { ...p, required: false } : p,
        ),
      },
      "Site Operations",
    );
    repo.save("customTrackingEntries", entry);
    repo.save("customTrackingEntries", {
      ...entry,
      id: "missing",
      values: { ...entry.values, holes: "" },
    });
    repo.save("customTrackingEntries", {
      ...entry,
      id: "outside",
      date: "2026-10-13",
      values: { ...entry.values, holes: "100" },
    });
    expect(
      customMetricSummaries(
        repo.getSnapshot(),
        "project-demo",
        "2026-10-12",
        "2026-10-12",
      ),
    ).toMatchObject([
      { label: "Blasting · Holes drilled", unit: "holes", count: 1, total: 0 },
    ]);
    expect(
      customMetricSummaries(
        repo.getSnapshot(),
        "project-demo",
        "2026-10-13",
        "2026-10-13",
      )[0].total,
    ).toBe(100);
    expect(customMetricSummaries(repo.getSnapshot(), "other", "", "")).toEqual(
      [],
    );
  });
  it("rejects duplicate parameters and maps hosted metadata and records without collapsing zero", () => {
    expect(
      customTrackingDefinitionSchema.safeParse({
        ...definition,
        parameters: [definition.parameters![0], definition.parameters![0]],
      }).success,
    ).toBe(false);
    const audit = {
      entry_created_at: null,
      created_at: stamp,
      updated_at: stamp,
      created_by: null,
      updated_by: null,
    };
    const hosted = customDefinitionFromRow({
      id: "blasting",
      organization_id: "org",
      project_id: "project-demo",
      name: "Blasting",
      description: null,
      data_type: "text",
      unit: null,
      show_on_dashboard: false,
      status: "active",
      has_recorded_history: true,
      configuration_version: 1,
      configuration_versions: [],
      parameters: definition.parameters!,
      ...audit,
    });
    expect(hosted.parameters).toEqual(definition.parameters);
    const hostedEntry = customEntryFromRow({
      id: entry.id,
      organization_id: "org",
      project_id: "project-demo",
      definition_snapshot: null,
      definition_id: "blasting",
      record_date: entry.date,
      number_value: null,
      boolean_value: null,
      date_value: null,
      text_value: null,
      parameter_values: entry.values!,
      ...audit,
    });
    expect(hostedEntry.values?.holes).toBe("0");
  });
});
