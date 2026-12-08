import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";
import { fields } from "@/components/form-fields";
import {
  defaultTrackingCatalog,
  coreParameters,
  defaultMetricConfiguration,
  defaultMetricRecords,
  defaultMetricSummaries,
  validateDefaultConfiguration,
  validateDefaultValues,
  type DefaultMetricId,
} from "@/lib/default-tracking";
import {
  loadTrackingDefaults,
  siteTrackingWorkspace,
  trackingGroups,
  trackingItems,
  trackingWorkspaceSchema,
  workspaceTrackingGroups,
  workspaceTrackingItems,
} from "@/lib/tracking-workspace";
import {
  trackingDeletionPlan,
  trackingLayout,
  restoreTrackingMetric,
} from "@/lib/tracking-removal";
import { todayOnSiteItems } from "@/lib/today-on-site";
import { TrackingWorkspaceSettings } from "@/components/tracking-workspace";
import { TrackingDisplayProvider } from "@/components/tracking-display";
import { PageHeading, Field, Table } from "@/components/ui";

const mock = vi.hoisted(() => ({ value: {} as object }));
vi.mock("@/components/store", () => ({ useStore: () => mock.value }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
const photo = "data:image/jpeg;base64,test";
function setup() {
  let stored: string | null = null;
  const repo = new Repository({
    read: () => stored,
    write: (v) => {
      stored = v;
    },
  });
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  const db = createSeed(photo);
  db.projects.push({ ...db.projects[0], id: "second-site" });
  repo.replace(db);
  return { repo, projectId: db.projects[0].id };
}
const extra = {
  id: "extra-number",
  name: "Additional quantity",
  dataType: "number" as const,
  unit: "m",
  required: false,
  showOnDashboard: true,
};

describe("site-owned default configuration", () => {
  it("uses the same core contracts in the database and frontend", () => {
    const sql = readFileSync(
      new URL(
        "../supabase/migrations/" +
          readdirSync(new URL("../supabase/migrations/", import.meta.url)).find(
            (name) => name.endsWith("_default_tracking_overrides.sql"),
          ),
        import.meta.url,
      ),
      "utf8",
    );
    const originalCatalog = JSON.parse(sql.match(/\$catalog\$\n select '(.*)'::jsonb;/)![1].replace(/''/g, "'"));
    // Later migrations add built-ins; this migration remains a historical contract.
    expect(Object.keys(defaultTrackingCatalog)).toEqual(expect.arrayContaining(Object.keys(originalCatalog)));
  });
  for (const id of Object.keys(defaultTrackingCatalog) as DefaultMetricId[]) {
    it(`${id}: saves an override with stable identity, controls and fallback on another site`, () => {
      const { repo, projectId } = setup(),
        before = repo.getSnapshot();
      const config = defaultMetricConfiguration(before, projectId, id);
      expect(config.parameters).toEqual(coreParameters(id));
      const settings = trackingWorkspaceSchema.parse({
        ...siteTrackingWorkspace(before, projectId),
        defaultMetricOverrides: [
          {
            ...config,
            name: `Named ${id}`,
            description: "Site guidance",
            group: id === "daily-work-notes" ? "Daily Work" : "Accounts",
            parameters: [...config.parameters, extra],
          },
        ],
      });
      repo.save("trackingWorkspaces", settings);
      const saved = repo.getSnapshot();
      const item = workspaceTrackingItems(saved, projectId).find((row) => row.id === id);
      // The legacy Daily Work definition/history remains configurable, but its
      // retired link must not return to the activity-only sidebar.
      if (id === "work") expect(item).toBeUndefined();
      else expect(item).toMatchObject({
        label: `Named ${id}`,
        group: id === "daily-work-notes" ? "Daily Work" : "Accounts",
        href: trackingItems.find((row) => row.id === id)!.href,
      });
      expect(defaultMetricConfiguration(saved, "second-site", id)).toEqual(
        defaultMetricConfiguration(before, "second-site", id),
      );
      expect(defaultMetricRecords(saved, projectId, id).map(row=>{const copy={...row};delete copy.trackingDefinition;return copy;})).toEqual(
        defaultMetricRecords(before, projectId, id),
      );
      expect(
        defaultMetricConfiguration(
          JSON.parse(JSON.stringify(saved)),
          projectId,
          id,
        ),
      ).toMatchObject({
        name: `Named ${id}`,
        parameters: [...config.parameters, extra],
      });
      expect(() =>
        validateDefaultConfiguration(saved, projectId, {
          ...settings,
          defaultMetricOverrides: [
            { ...config, parameters: config.parameters.slice(1) },
          ],
        }),
      ).not.toThrow();
    });
  }
  for (const id of trackingGroups) {
    if (id === "Work Diary") continue; // Retired group remains valid for migration only.
    it(`${id}: group names and descriptions change without changing the internal group ID`, () => {
      const { repo, projectId } = setup();
      const db = repo.getSnapshot();
      const settings = {
        ...siteTrackingWorkspace(db, projectId),
        defaultGroupOverrides: [
          { id, name: `Named ${id}`, description: "Group guidance" },
        ],
      };
      repo.save("trackingWorkspaces", settings);
      expect(
        workspaceTrackingGroups(
          siteTrackingWorkspace(repo.getSnapshot(), projectId),
        ).find((g) => g.id === id),
      ).toMatchObject({
        id,
        name: `Named ${id}`,
        description: "Group guidance",
      });
      expect(
        workspaceTrackingGroups(
          siteTrackingWorkspace(repo.getSnapshot(), "second-site"),
        ).find((g) => g.id === id)!.name,
      ).toBe(id === "Attendance" ? "Workforce" : id === "Daily Work" ? "Work Log" : id);
    });
  }
  it("retains core fields, validation and units for every supported record form", () => {
    for (const id of Object.keys(defaultTrackingCatalog) as DefaultMetricId[]) {
      const spec = defaultTrackingCatalog[id];
      if (id === "attendance" || id === "work-log" || id === "daily-work-notes") continue;
      for (const field of fields[spec.collection as keyof typeof fields] ??
        []) {
        if (field.key === "material") continue;
        const configuredField = coreParameters(id).find((p) => p.id === field.key);
        if (!configuredField && field.optional) continue;
        expect(configuredField, `${id}:${field.key}`).toMatchObject({
          dataType:
            field.type === "number"
              ? "number"
              : field.type === "date"
                ? "date"
                : "text",
          required: !field.optional,
        });
      }
    }
  });
  it("keeps saved numeric values, including zero, in dated dashboard totals and versions recorded type/unit", () => {
    const { repo, projectId } = setup(),
      db = repo.getSnapshot();
    const config = {
      ...defaultMetricConfiguration(db, projectId, "labour"),
      parameters: [...coreParameters("labour"), extra],
    };
    repo.save("trackingWorkspaces", {
      ...siteTrackingWorkspace(db, projectId),
      defaultMetricOverrides: [config],
    });
    const row = {...db.labour[0],id:"new-version-row",date:"1900-01-03"};
    repo.save("labour", { ...row, trackingValues: { [extra.id]: "0" } });
    expect(
      defaultMetricSummaries(repo.getSnapshot(), projectId, row.date, row.date),
    ).toMatchObject([{ count: 1, total: 0, unit: "m" }]);
    expect(
      defaultMetricSummaries(
        repo.getSnapshot(),
        projectId,
        "1900-01-01",
        "1900-01-02",
      ),
    ).toMatchObject([{ count: 0, total: 0 }]);
    expect(() =>
      repo.save("trackingWorkspaces", {
        ...siteTrackingWorkspace(repo.getSnapshot(), projectId),
        defaultMetricOverrides: [
          {
            ...config,
            parameters: [...coreParameters("labour"), { ...extra, unit: "kg" }],
          },
        ],
      }),
    ).not.toThrow();
    expect(repo.getSnapshot().labour.find((r) => r.id === row.id)!.count).toBe(
      row.count,
    );
    const reset = loadTrackingDefaults(
      siteTrackingWorkspace(repo.getSnapshot(), projectId),
    );
    repo.save("trackingWorkspaces", reset);
    expect(
      defaultMetricSummaries(repo.getSnapshot(), projectId, row.date, row.date),
    ).toEqual(expect.arrayContaining([expect.objectContaining({count:1,total:0,unit:"m"})]));
  });
  it("requires added fields only on new entries and validates all four types without backfilling historical records", () => {
    const { repo, projectId } = setup();
    const config = {
      ...defaultMetricConfiguration(repo.getSnapshot(), projectId, "labour"),
      parameters: [
        ...coreParameters("labour"),
        { ...extra, required: true },
        {
          ...extra,
          id: "text",
          name: "Notes extra",
          dataType: "text" as const,
          unit: "",
          showOnDashboard: false,
        },
        {
          ...extra,
          id: "yes",
          name: "Yes extra",
          dataType: "yes_no" as const,
          unit: "",
          showOnDashboard: false,
        },
        {
          ...extra,
          id: "extra-date",
          name: "Date extra",
          dataType: "date" as const,
          unit: "",
          showOnDashboard: false,
        },
      ],
    };
    expect(() => validateDefaultValues(config, {}, false)).not.toThrow();
    expect(() => validateDefaultValues(config, {}, true)).toThrow(/required/);
    expect(() =>
      validateDefaultValues(
        config,
        {
          "extra-number": "0",
          text: "note",
          yes: "No",
          "extra-date": "2026-10-14",
        },
        true,
      ),
    ).not.toThrow();
    for (const values of [
      { "extra-number": "bad" },
      { yes: "maybe" },
      { "extra-date": "2026-02-30" },
      { unknown: "bad" },
    ] as Record<string, string>[])
      expect(() => validateDefaultValues(config, values, false)).toThrow();
  });
  it("moves removal and deletion boundaries with effective placement while retaining restore configuration", () => {
    const { repo, projectId } = setup();
    const db = repo.getSnapshot();
    const config = {
      ...defaultMetricConfiguration(db, projectId, "cement"),
      group: "Accounts",
      name: "Site cement",
    };
    const settings = {
      ...siteTrackingWorkspace(db, projectId),
      defaultMetricOverrides: [config],
      hiddenGroups: ["Accounts"],
    };
    repo.save("trackingWorkspaces", settings);
    const plan = trackingDeletionPlan(repo.getSnapshot(), projectId, {
      kind: "group",
      id: "Accounts",
    });
    expect(plan.recordCount).toBeGreaterThan(0);
    const layout = trackingLayout(repo.getSnapshot(), projectId);
    expect(
      layout.removedGroups
        .find((g) => g.id === "Accounts")!
        .items.some((m) => m.id === "cement"),
    ).toBe(true);
    const restored = restoreTrackingMetric(
      repo.getSnapshot(),
      projectId,
      layout.removedGroups
        .find((g) => g.id === "Accounts")!
        .items.find((m) => m.id === "cement")!,
    );
    repo.save("trackingWorkspaces", restored);
    expect(
      workspaceTrackingItems(repo.getSnapshot(), projectId).find(
        (m) => m.id === "cement",
      ),
    ).toMatchObject({ label: "Site cement", group: "Accounts" });
  });
  it("uses stable material IDs for Today evidence when a metric has been renamed", () => {
    const { repo, projectId } = setup();
    const db = repo.getSnapshot(),
      config = {
        ...defaultMetricConfiguration(db, projectId, "steel"),
        name: "Site reinforcing",
      };
    repo.save("trackingWorkspaces", {
      ...siteTrackingWorkspace(db, projectId),
      defaultMetricOverrides: [config],
    });
    expect(
      todayOnSiteItems(
        repo.getSnapshot(),
        projectId,
        db.transactions.find(
          (r) => r.material === "Steel" && r.type === "Consumed",
        )!.date,
      ).find((r) => r.id === "materials")!.recorded,
    ).toBe(true);
  });
  it("offers group menus and metric field editing only to admins", () => {
    const { repo, projectId } = setup();
    mock.value = { db: repo.getSnapshot(), role: "Super Admin" };
    let html = renderToStaticMarkup(
      createElement(TrackingWorkspaceSettings, {
        projectId,
        onEditMetric: () => {},
      }),
    );
    expect((html.match(/aria-label="Actions for [^"]+ group"/g) ?? []).length).toBe(6);
    expect((html.match(/aria-label="Actions for (?![^"]+ group")[^"]+"/g) ?? []).length).toBe(16);
    expect(html).not.toContain(">Configure group");
    mock.value = { db: repo.getSnapshot(), role: "Employee" };
    html = renderToStaticMarkup(
      createElement(TrackingWorkspaceSettings, {
        projectId,
        onEditMetric: () => {},
      }),
    );
    expect(html).not.toContain('aria-label="Actions for Machinery"');
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [projectId],
    }));
    expect(() =>
      repo.save(
        "trackingWorkspaces",
        siteTrackingWorkspace(repo.getSnapshot(), projectId),
      ),
    ).toThrow(/Super Admin/);
  });
  it("applies names and field labels to forms, history and page headings", () => {
    const { repo, projectId } = setup();
    const db = repo.getSnapshot(),
      config = {
        ...defaultMetricConfiguration(db, projectId, "labour"),
        name: "Labour headcount",
        description: "Site-specific headcounts",
        parameters: coreParameters("labour").map((p) =>
          p.id === "count" ? { ...p, name: "Workers on shift" } : p,
        ),
      };
    repo.save("trackingWorkspaces", {
      ...siteTrackingWorkspace(db, projectId),
      defaultMetricOverrides: [config],
    });
    // React's typed static-render fixture supplies children explicitly.
    const html = renderToStaticMarkup(
      // eslint-disable-next-line react/no-children-prop
      createElement(TrackingDisplayProvider, {
        db: repo.getSnapshot(),
        projectId,
        path: "/labour",
        children: [
          createElement(PageHeading, {
            key: "heading",
            title: "Labour Count / Day",
            description: "Default",
          }),
          // eslint-disable-next-line react/no-children-prop
          createElement(Field, {
            key: "field",
            label: "Labourers present",
                children: createElement("input"),
          }),
          createElement(Table, {
            key: "table",
            rows: [{ id: "zero" }],
            columns: [{ title: "count", render: () => "0" }],
          }),
        ],
      }),
    );
    expect(html).toContain("Labour headcount");
    expect(html).toContain("Site-specific headcounts");
    expect(html).toContain("Workers on shift");
    expect(html).toContain(">0</td>");
  });
});
