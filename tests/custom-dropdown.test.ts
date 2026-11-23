import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createSeed } from "../src/lib/seed";
import { Repository } from "../src/lib/repository";
import type { Access } from "../src/lib/auth-models";
import {
  customMetricSnapshot, customTrackingDefinitionSchema, validateMetricEntry,
  type CustomTrackingDefinition, type CustomTrackingEntry,
} from "../src/lib/custom-tracking";
import {
  dropdownFieldLabel, inlineDropdownValue, linkedListField, linkedActivitySourceLists, linkedFieldValue, linkedMetricChoices,
  linkedMetricSources, validateLinkedDropdownRecord,
} from "../src/lib/linked-metric";
import { siteTrackingWorkspace } from "../src/lib/tracking-workspace";
import { visibleTrackingGroups } from "../src/lib/tracking-group-navigation";
import { MetricParametersEditor } from "../src/components/tracking-parameters";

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
  it("keeps Stores inventory writes separate from daily usage grants", () => {
    const db = createSeed(photo);
    const site = db.projects[0].id;
    let access: Access = { role: "Super Admin", projectIds: [site] };
    const repo = new Repository({ read: () => null, write: () => {} });
    repo.setAccessProvider(() => access);
    repo.replace(db);
    access = { role: "Employee", projectIds: [site], trackingMetricIds: { [site]: ["stores"] },
      trackingViewMetricIds: { [site]: ["stores", "store-items"] } };
    repo.refreshAccess();
    const inventory = db.storeItems[0];
    expect(() => repo.save("storeItems", { ...inventory, name: "Updated pump" })).toThrow(/permission/);
    expect(repo.getSnapshot().storeItems[0].name).toBe(inventory.name);
    access = { ...access, trackingMetricIds: { [site]: ["stores", "store-items"] } };
    repo.refreshAccess();
    expect(() => repo.save("storeItems", { ...inventory, name: "Updated pump" })).not.toThrow();
    expect(repo.getSnapshot().storeItems[0].name).toBe("Updated pump");
  });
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
    const sourceId = `custom:${registerId}`;
    expect(visibleTrackingGroups(db, site, null, false).flatMap(group => group.items).map(item => item.id)).not.toContain(sourceId);
    const source = linkedMetricSources(db, site, [sourceId], logId, "Daily Work")[0];
    expect(source?.name).toBe("Bridge piers");
    expect(linkedMetricSources(db, site, [], logId, "Daily Work")).toEqual([]);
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

  it("offers only active lists in the selected group and links a list through one required field", () => {
    const db = createSeed(photo);
    const site = db.projects[0].id;
    const otherId = "77777777-7777-4777-8777-777777777777";
    const piers = definition(site, registerId, "Piers", [
      { id: "name", name: "Name", dataType: "text", unit: "", required: true, showOnDashboard: false },
    ], "register");
    const piling = definition(site, otherId, "Piling rigs", [
      { id: "name", name: "Name", dataType: "text", unit: "", required: true, showOnDashboard: false },
    ], "register");
    const pour = definition(site, logId, "Concrete Pour Log", [
      { id: "quantity", name: "Quantity poured", dataType: "number", unit: "m³", required: true, showOnDashboard: false },
    ]);
    db.customTrackingDefinitions.push(piers, piling, pour);
    db.trackingWorkspaces = [{ ...siteTrackingWorkspace(db, site), groups: [
      { id: "bridge-works", name: "Bridge Works", description: "" },
    ], customItems: [
      { definitionId: registerId, group: "bridge-works", hidden: false },
      { definitionId: otherId, group: "bridge-works", hidden: false },
      { definitionId: logId, group: "bridge-works", hidden: false },
    ] }];
    const sources = linkedMetricSources(db, site, null, logId, "bridge-works");
    expect(sources.map(source => source.name)).toEqual(["Piers", "Piling rigs"]);
    expect(sources.every(source => source.groupId === "bridge-works")).toBe(true);
    expect(sources.some(source => ["machinery", "employees", "non-technical-employees"].includes(source.id))).toBe(false);
    const first = [linkedListField(sources[0], "linked-pier"), ...pour.parameters!];
    expect(first[0]).toMatchObject({ id: "linked-pier", name: "Piers", dataType: "dropdown", required: true,
      sourceMetricId: `custom:${registerId}` });
    expect(linkedListField(sources[1], "linked-rig")).toMatchObject({
      id: "linked-rig", name: "Piling rigs", sourceMetricId: `custom:${otherId}` });
    db.customTrackingDefinitions[2] = { ...pour, parameters: first };
    expect(linkedActivitySourceLists(db, site)[`custom:${logId}`]).toEqual([sources[0]]);
  });

  it("shows only the entered item name in picker options while retaining distinct IDs", () => {
    const db = createSeed(photo);
    const site = db.projects[0].id;
    const register = definition(site, registerId, "Piers", [
      { id: "description", name: "Description", dataType: "text", unit: "", required: false, showOnDashboard: false },
      { id: "name", name: "Name", dataType: "text", unit: "", required: true, showOnDashboard: false },
    ], "register");
    db.customTrackingDefinitions.push(register);
    db.customTrackingEntries.push(
      entry(site, registerId, recordId, "2026-11-10", { description: "Pier at north bank", name: "P1" }, register),
      entry(site, registerId, "88888888-8888-4888-8888-888888888888", "2026-11-11", { name: "Pier 12" }, register),
      entry(site, registerId, "99999999-9999-4999-8999-999999999999", "2026-11-12", { name: "P1" }, register),
    );
    const choices = linkedMetricChoices(db, site, `custom:${registerId}`);
    expect(choices.map(choice => choice.pickerLabel)).toEqual(["P1", "Pier 12", "P1"]);
    const first = linkedFieldValue(`custom:${registerId}`, choices[0]);
    const duplicate = linkedFieldValue(`custom:${registerId}`, choices[2]);
    expect(JSON.parse(first).recordId).toBe(recordId);
    expect(first).not.toBe(duplicate);
    const linked = { id: "pier", name: "Pier Number", dataType: "dropdown" as const, unit: "",
      required: true, showOnDashboard: false, sourceMetricId: `custom:${registerId}`, choices: [] };
    expect(dropdownFieldLabel(db, site, linked, first, null)).toBe("P1");
    const savedPour = entry(site, logId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "2026-11-13", { pier: first },
      definition(site, logId, "Concrete Pour Log", [linked]));
    expect(dropdownFieldLabel(db, site, linked, savedPour.values?.pier, null)).toBe("P1");
    const html = renderToStaticMarkup(createElement(MetricParametersEditor, {
      parameters: [linked], setParameters: () => {}, expandedId: "pier", setExpandedId: () => {},
      linkSources: [{ id: `custom:${registerId}`, name: "Piers", groupId: "bridge-works" }],
      linkGroupName: "Bridge Works",
    }));
    expect(html).toContain("Pier Number");
    expect(html).toContain("From Piers · Required");
    expect(html).toContain("Source list");
    expect(html).toContain("Choose a list in this group");
    expect(html).not.toContain("Lists in Bridge Works");
  });

  it("lets an activity editor select P2 without granting writes to its source list", () => {
    const db = createSeed(photo);
    const site = db.projects[0].id;
    const register = definition(site, registerId, "Piers", [
      { id: "name", name: "Name", dataType: "text", unit: "", required: true, showOnDashboard: false },
    ], "register");
    const linked = { id: "pier", name: "Select from Piers", dataType: "dropdown" as const, unit: "", required: true,
      showOnDashboard: false, sourceMetricId: `custom:${registerId}`, choices: [] };
    const log = definition(site, logId, "Concrete Pour Log", [linked,
      { id: "quantity", name: "Quantity poured", dataType: "number", unit: "m³", required: true, showOnDashboard: false }]);
    const p2 = entry(site, registerId, recordId, "2026-11-10", { name: "P2" }, register);
    db.customTrackingDefinitions.push(register, log);
    db.customTrackingEntries.push(p2);
    db.trackingWorkspaces = [{ ...siteTrackingWorkspace(db, site), groups: [
      { id: "bridge-works", name: "Bridge Works", description: "" },
    ], customItems: [
      { definitionId: registerId, group: "bridge-works", hidden: false },
      { definitionId: logId, group: "bridge-works", hidden: false },
    ] }];
    let access: Access = { role: "Super Admin", projectIds: [site] };
    const repo = new Repository({ read: () => null, write: () => {} });
    repo.setAccessProvider(() => access);
    repo.replace(db);
    access = { role: "Employee", projectIds: [site], trackingMetricIds: { [site]: [`custom:${logId}`] },
      trackingViewMetricIds: { [site]: [`custom:${registerId}`, `custom:${logId}`] } };
    repo.refreshAccess();
    const selected = linkedFieldValue(`custom:${registerId}`, linkedMetricChoices(db, site, `custom:${registerId}`)[0]);
    const pour = entry(site, logId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "2026-11-11",
      { pier: selected, quantity: "12" }, log);
    expect(() => repo.save("customTrackingEntries", pour)).not.toThrow();
    expect(repo.getSnapshot().customTrackingEntries.find(row => row.id === pour.id)?.values?.quantity).toBe("12");
    const p3 = entry(site, registerId, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "2026-11-11", { name: "P3" }, register);
    expect(() => repo.save("customTrackingEntries", p3)).toThrow(/permission/);
    expect(() => repo.save("customTrackingEntries", { ...p2, values: { name: "P2 renamed" } })).toThrow(/permission/);
    expect(() => repo.remove("customTrackingEntries", p2.id)).toThrow(/permission/);
    access = { ...access, trackingMetricIds: { [site]: [`custom:${logId}`, `custom:${registerId}`] } };
    repo.refreshAccess();
    expect(() => repo.save("customTrackingEntries", p3)).not.toThrow();
    expect(repo.getSnapshot().customTrackingEntries.some(row => row.id === p3.id)).toBe(true);
  });
});
