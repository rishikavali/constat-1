import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSeed } from "@/lib/seed";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { WorkSheetPage } from "@/components/work-sheet";

const site = "project-demo";
const state = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createSeed>,
  role: "Super Admin",
  readOnly: false,
  trackingViewMetricIds: null as string[] | null,
  trackingMetricIds: null as string[] | null,
}));
vi.mock("@/components/store", () => ({ useStore: () => state }));

const render = () => renderToStaticMarkup(createElement(WorkSheetPage, { projectId: site, onOpenHistory: () => {} }));

describe("Work Sheet active and historical presentation", () => {
  beforeEach(() => {
    state.db = createSeed("data:image/png;base64,test");
    state.trackingViewMetricIds = null;
    state.trackingMetricIds = null;
  });

  it("shows the empty active sheet while keeping permitted earlier sheets accessible", () => {
    state.db.defaultTrackingEntries.push({
      id: "earlier-row", projectId: site, metricId: "work-log",
      definition: defaultMetricConfiguration(state.db, site, "work-log"),
      date: "2026-10-01",
      values: { date: "2026-10-01", description: "Earlier excavation", quantity: "3", unit: "m³", remarks: "" },
      createdAt: "2026-10-01T08:00:00.000Z", updatedAt: "2026-10-01T08:00:00.000Z",
    });
    const html = render();
    expect(html).toContain("No work items yet");
    expect(html).toContain("Earlier dated sheets");
    expect(html).not.toContain("Earlier excavation");
    expect(html).not.toContain("Earlier sheets remain available");
    state.trackingViewMetricIds = [];
    expect(render()).not.toContain("Earlier dated sheets");
  });
});
