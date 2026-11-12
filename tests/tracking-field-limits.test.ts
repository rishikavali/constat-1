import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Repository } from "@/lib/repository";
import { createSeed } from "@/lib/seed";
import { defaultMetricConfiguration, coreParameters, validateDefaultValues } from "@/lib/default-tracking";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { flexibleTemplate } from "@/lib/versioned-tracking";
import { statistics } from "@/lib/statistics";
import { MetricParametersEditor } from "@/components/tracking-parameters";

const stamp = "2026-10-14T12:00:00Z";
const extras = (count: number) => Array.from({ length: count }, (_, i) => ({
  id: `extra-${i}`, name: `Extra ${i + 1}`, dataType: "number" as const,
  unit: "kg", required: true, showOnDashboard: true,
}));
const values = (count: number) => Object.fromEntries(extras(count).map((p) => [p.id, "0"]));
function setup() {
  let raw: string | null = null;
  const repo = new Repository({ read: () => raw, write: (value) => { raw = value; } });
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  const db = createSeed("data:image/jpeg;base64,test");
  db.labour = [];
  repo.replace(db);
  const site = db.projects[0].id;
  const configure = (count: number) => {
    repo.save("trackingWorkspaces", {
      ...siteTrackingWorkspace(repo.getSnapshot(), site),
      defaultMetricOverrides: [{
        ...defaultMetricConfiguration(repo.getSnapshot(), site, "labour"),
        parameters: [...coreParameters("labour"), ...extras(count)],
      }],
    });
    return defaultMetricConfiguration(repo.getSnapshot(), site, "labour");
  };
  return { repo, site, configure };
}

describe("distinct tracking field limits", () => {
  it("keeps 20 additional fields in the original workflow and routes 21 through the configurable form", () => {
    const { repo, site, configure } = setup();
    const original = configure(20);
    expect(original.parameters.length).toBeGreaterThan(20);
    expect(flexibleTemplate(original)).toBe(false);
    const old = {
      id: "original", projectId: site, date: "2026-10-13", count: 0,
      notes: "", trackingValues: values(20), createdAt: stamp, updatedAt: stamp,
    };
    repo.save("labour", old);
    const snapshot = repo.getSnapshot().labour[0];
    const configurable = configure(21);
    expect(flexibleTemplate(configurable)).toBe(true);
    expect(() => validateDefaultValues(configurable, values(21), true)).toThrow(/20 additional fields/);
    repo.save("defaultTrackingEntries", {
      id: "configurable", projectId: site, metricId: "labour", definition: configurable,
      date: "2026-10-14", values: { date: "2026-10-14", count: "3", ...values(21) },
      createdAt: stamp, updatedAt: stamp,
    });
    expect(repo.getSnapshot().defaultTrackingEntries[0].values).toEqual({ date: "2026-10-14", count: "3", ...values(21) });
    repo.save("labour", { ...snapshot, notes: "Historical edit" });
    expect(repo.getSnapshot().labour[0].trackingDefinition).toEqual(snapshot.trackingDefinition);
    expect(repo.getSnapshot().labour[0].trackingValues).toEqual(values(20));
    expect(statistics(repo.getSnapshot(), site, "2026-10-14", "2026-10-14").labourers).toBe(3);
    repo.reload();
    expect(repo.getSnapshot().defaultTrackingEntries[0].definition).toEqual(configurable);
  });
  it("saves all 50 template fields without truncation and rejects 51 before persistence", () => {
    const { repo, site, configure } = setup();
    const extraCount = 50 - coreParameters("labour").length;
    const config = configure(extraCount);
    expect(config.parameters).toHaveLength(50);
    expect(flexibleTemplate(config)).toBe(true);
    repo.save("defaultTrackingEntries", {
      id: "fifty", projectId: site, metricId: "labour", definition: config,
      date: "2026-10-14", values: { date: "2026-10-14", count: "0", notes: "All fields", ...values(extraCount) },
      createdAt: stamp, updatedAt: stamp,
    });
    expect(Object.keys(repo.getSnapshot().defaultTrackingEntries[0].values)).toHaveLength(50);
    const before = JSON.stringify(repo.getSnapshot());
    expect(() => configure(extraCount + 1)).toThrow();
    expect(JSON.stringify(repo.getSnapshot())).toBe(before);
  });
  it("retains the custom metric limit of 20 and explains each editor's actual cap before saving", () => {
    const { repo, site } = setup();
    const metric = {
      id: "custom-limit", projectId: site, name: "Custom limit", description: "",
      dataType: "text" as const, unit: "", showOnDashboard: false, status: "Active" as const,
      parameters: extras(20), createdAt: stamp, updatedAt: stamp,
    };
    repo.saveTrackingMetric(metric, "Materials");
    expect(repo.getSnapshot().customTrackingDefinitions.find((d) => d.id === metric.id)?.parameters).toHaveLength(20);
    const before = JSON.stringify(repo.getSnapshot());
    expect(() => repo.saveTrackingMetric({ ...metric, parameters: extras(21) }, "Materials")).toThrow();
    expect(JSON.stringify(repo.getSnapshot())).toBe(before);
    for (const max of [20, 50]) {
      const html = renderToStaticMarkup(createElement(MetricParametersEditor, {
        parameters: extras(max), setParameters: () => {}, expandedId: null, setExpandedId: () => {}, maxParameters: max,
      }));
      expect(html.replace(/<[^>]+>/g, "")).toContain("Field limit reached. Remove a field before adding another.");
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Add field/);
    }
  });
});
