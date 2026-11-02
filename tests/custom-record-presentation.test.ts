import { describe, expect, it } from "vitest";
import { recordFieldColumns, recordedFieldLabel, recordedFieldValue } from "../src/lib/custom-record-presentation";
import type { CustomTrackingDefinition, CustomTrackingEntry } from "../src/lib/custom-tracking";

const stamp = "2026-10-31T06:00:00.000Z";
const current: CustomTrackingDefinition = {
  id: "moisture", projectId: "site", name: "Moisture reading", description: "",
  dataType: "text", unit: "", showOnDashboard: false, status: "Active",
  version: 2, createdAt: stamp, updatedAt: stamp,
  parameters: [
    { id: "moisture", name: "Moisture", dataType: "number", unit: "%", required: true, showOnDashboard: false },
    { id: "batches", name: "Batches", dataType: "number", unit: "batches", required: false, showOnDashboard: false },
    { id: "approved", name: "Approved", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
  ],
};
function entry(id: string, definition: CustomTrackingEntry["definition"], values: Record<string, string>): CustomTrackingEntry {
  return { id, projectId: "site", definitionId: "moisture", definition, date: "2026-10-31", value: "", values, createdAt: stamp, updatedAt: stamp };
}

describe("custom record columns", () => {
  it("omits repeated units and retains the exact configured unit casing", () => {
    expect(recordedFieldLabel(current.parameters![1])).toBe("Batches");
    expect(recordedFieldLabel({ ...current.parameters![0], name: "Quantity", unit: "m³" })).toBe("Quantity (m³)");
  });
  it("uses configured order and keeps zero, No, and missing values distinct", () => {
    const record = entry("one", current, { moisture: "0", approved: "No" });
    const columns = recordFieldColumns(current, [record]);
    expect(columns.map((column) => column.heading)).toEqual(["Moisture (%)", "Batches", "Approved"]);
    expect(columns.map((column) => recordedFieldValue(record, current, column))).toEqual(["0", undefined, "No"]);
  });

  it("places historical units and labels in separate columns without conversion", () => {
    const old = { ...current, version: 1, parameters: [
      { ...current.parameters![0], name: "Water content", unit: "kg" },
      current.parameters![1],
    ] };
    const record = entry("old", old, { moisture: "12", batches: "3" });
    const columns = recordFieldColumns(current, [record]);
    expect(columns.map((column) => column.heading)).toEqual(["Moisture (%)", "Batches", "Approved", "Water content (kg)"]);
    expect(columns.map((column) => recordedFieldValue(record, current, column))).toEqual([undefined, "3", undefined, "12"]);
  });

  it("does not assign a current unit to an unversioned legacy value", () => {
    const record = entry("legacy", undefined, { moisture: "4" });
    const columns = recordFieldColumns(current, [record]);
    expect(columns.at(-1)?.heading).toBe("Earlier field moisture (unit unavailable)");
    expect(recordedFieldValue(record, current, columns[0])).toBeUndefined();
    expect(recordedFieldValue(record, current, columns.at(-1)!)).toBe("4");
  });
});
