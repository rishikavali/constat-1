import { describe, expect, it } from "vitest";
import { createSeed } from "../src/lib/seed";
import {
  customMetricSnapshot, customTrackingDefinitionSchema, validateMetricEntry,
  type CustomTrackingDefinition, type CustomTrackingEntry,
} from "../src/lib/custom-tracking";
import {
  dropdownFieldLabel, inlineDropdownValue, linkedFieldValue, linkedMetricChoices,
  linkedMetricSources, validateLinkedDropdownRecord,
} from "../src/lib/linked-metric";
import { siteTrackingWorkspace } from "../src/lib/tracking-workspace";

const stamp = "2026-11-11T08:00:00.000Z";
const registerId = "11111111-1111-4111-8111-111111111111";
const logId = "22222222-2222-4222-8222-222222222222";
const recordId = "33333333-3333-4333-8333-333333333333";
const choiceId = "44444444-4444-4444-8444-444444444444";
const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=";

function definition(projectId: string, id: string, name: string, parameters: CustomTrackingDefinition["parameters"], metricRole: "register" | "activity" = "activity") {
  return customTrackingDefinitionSchema.parse({ id, projectId, name, description: "", dataType: "text", unit: "",
    showOnDashboard: false, status: "Active", metricRole, parameters, createdAt: stamp, updatedAt: stamp });
}
function entry(projectId: string, definitionId: string, id: string, date: string, values: Record<string, string>, source: CustomTrackingDefinition): CustomTrackingEntry {
  return { id, projectId, definitionId, date, value: "", values, definition: customMetricSnapshot(source), createdAt: stamp, updatedAt: stamp };
}

describe("custom metric dropdowns", () => {
  it("records P3 on two dates from inline choices without creating a register", () => {
    const db = createSeed(photo);
    const site = db.projects[0].id;
    const pier = { id: "pier", name: "Pier", dataType: "dropdown" as const, unit: "", required: true,
      showOnDashboard: false, choices: [{ id: choiceId, label: "P3" }] };
    const log = definition(site, logId, "Concrete Pour Log", [pier,
      { id: "quantity", name: "Quantity poured", dataType: "number", unit: "m³", required: true, showOnDashboard: false }]);
    const selected = inlineDropdownValue(pier.choices[0]);
    const first = entry(site, logId, recordId, "2026-11-10", { pier: selected, quantity: "12" }, log);
    const second = entry(site, logId, "55555555-5555-4555-8555-555555555555", "2026-11-11", { pier: selected, quantity: "8" }, log);
    expect(() => validateMetricEntry(log, first)).not.toThrow();
    expect(() => validateMetricEntry(log, second)).not.toThrow();
    expect(dropdownFieldLabel(db, site, pier, first.values!.pier, null)).toBe("P3");
    expect(first.values!.quantity).toBe("12");
    expect(second.values!.quantity).toBe("8");
    expect(db.customTrackingDefinitions).toHaveLength(0);
  });

  it("keeps a linked record identifiable after rename and archive, and checks access for new links", () => {
    const db = createSeed(photo);
    const site = db.projects[0].id;
    const register = definition(site, registerId, "Bridge piers", [
      { id: "name", name: "Pier name", dataType: "text", unit: "", required: true, showOnDashboard: false },
    ], "register");
    const linked = { id: "pier", name: "Pier", dataType: "dropdown" as const, unit: "", required: true,
      showOnDashboard: false, sourceMetricId: `custom:${registerId}`, choices: [] };
    const log = definition(site, logId, "Concrete Pour Log", [linked]);
    const pier = entry(site, registerId, recordId, "2026-11-10", { name: "P3" }, register);
    db.customTrackingDefinitions.push(register, log);
    db.customTrackingEntries.push(pier);
    const workspace = siteTrackingWorkspace(db, site);
    db.trackingWorkspaces = [{ ...workspace, customItems: [
      { definitionId: registerId, group: "Daily Work", hidden: false },
      { definitionId: logId, group: "Daily Work", hidden: false },
    ] }];
    const source = linkedMetricSources(db, site, null).find(item => item.id === `custom:${registerId}`);
    expect(source?.name).toBe("Bridge piers");
    const selected = linkedFieldValue(source!.id, linkedMetricChoices(db, site, source!.id)[0]);
    const pour = entry(site, logId, "66666666-6666-4666-8666-666666666666", "2026-11-11", { pier: selected }, log);
    expect(() => validateLinkedDropdownRecord(db, pour, undefined, [`custom:${registerId}`])).not.toThrow();
    expect(() => validateLinkedDropdownRecord(db, pour, undefined, [])).toThrow(/can view/);
    pier.values!.name = "P3 renamed";
    expect(dropdownFieldLabel(db, site, linked, selected, [`custom:${registerId}`])).toBe("P3 renamed");
    pier.archivedAt = stamp;
    expect(linkedMetricChoices(db, site, source!.id)[0].active).toBe(false);
    expect(dropdownFieldLabel(db, site, linked, selected, [`custom:${registerId}`])).toBe("P3 renamed");
    expect(() => validateLinkedDropdownRecord(db, pour, undefined, [`custom:${registerId}`])).toThrow(/active source record/);
    expect(() => validateLinkedDropdownRecord(db, pour, pour, [`custom:${registerId}`])).not.toThrow();
  });
});
