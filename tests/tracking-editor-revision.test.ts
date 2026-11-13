import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { emptyDatabase } from "../src/lib/models";
import type { CustomTrackingDefinition } from "../src/lib/custom-tracking";

const harness = vi.hoisted(() => ({ states: [] as unknown[], cursor: 0, store: {} as object }));
vi.mock("react", async importOriginal => ({ ...await importOriginal<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = harness.cursor++;
    if (!(index in harness.states)) harness.states[index] = typeof initial === "function" ? initial() : initial;
    return [harness.states[index], (value: unknown) => { harness.states[index] = value; }];
  },
  useRef: (initial: unknown) => ({ current: initial }),
}));
vi.mock("../src/components/store", () => ({ useStore: () => harness.store }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { MetricForm } from "../src/components/custom-tracking";

beforeEach(() => { harness.states = []; harness.cursor = 0; });
it("an open editor submits its original revisions even after refreshed props and placement", async () => {
  const original = "2026-10-17T15:00:00.123456+00:00";
  const refreshed = "2026-10-17T15:01:00.654321+00:00";
  const db = emptyDatabase();
  const definition: CustomTrackingDefinition = { id: "metric", projectId: "site", name: "Metric", description: "",
    dataType: "number", unit: "kg", showOnDashboard: false, status: "Active", createdAt: new Date(original).toISOString(), updatedAt: new Date(original).toISOString(), serverUpdatedAt: original };
  db.trackingWorkspaces = [{ id: "site", projectId: "site", hiddenItems: [], customItems: [{ definitionId: "metric", group: "Materials" }], createdAt: new Date(original).toISOString(), updatedAt: new Date(original).toISOString(), serverUpdatedAt: original }];
  const saveTrackingMetric = vi.fn().mockResolvedValue(undefined);
  harness.store = { db, saveTrackingMetric };
  MetricForm({ projectId: "site", definition, initialGroup: "Materials", onClose: vi.fn() });
  harness.states[3] = "Updated Metric";
  db.trackingWorkspaces[0] = { ...db.trackingWorkspaces[0], serverUpdatedAt: refreshed, customItems: [{ definitionId: "metric", group: "Accounts" }] };
  harness.cursor = 0;
  const tree = MetricForm({ projectId: "site", definition: { ...definition, serverUpdatedAt: refreshed }, initialGroup: "Accounts", onClose: vi.fn() });
  const form = (tree as ReactElement<{ children: ReactElement<{ onSubmit: (event: { preventDefault: () => void }) => Promise<void> }> }>).props.children;
  await form.props.onSubmit({ preventDefault: vi.fn() });
  expect(saveTrackingMetric).toHaveBeenCalledWith(expect.objectContaining({ serverUpdatedAt: original }), "Materials", {
    mode: "edit", metricUpdatedAt: original, workspaceUpdatedAt: original,
  });
});
