import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MaterialStockPreview, materialStockAfterDraft } from "@/components/material-stock-preview";
import { createSeed } from "@/lib/seed";
import { inventory } from "@/lib/statistics";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { recordedMaterialStock } from "@/lib/versioned-tracking";

describe("material consumption stock preview", () => {
  it("shows the saved balance until a valid quantity is entered, then previews the draft", () => {
    const before = renderToStaticMarkup(createElement(MaterialStockPreview, { available: 10, draft: "", unit: "tonnes" }));
    expect(before).toContain("Available: 10 tonnes");
    expect(before).not.toContain("After this entry");
    const after = renderToStaticMarkup(createElement(MaterialStockPreview, { available: 10, draft: "2.5", unit: "tonnes" }));
    expect(after).toContain("Available: 10 tonnes");
    expect(after).toContain("After this entry: 7.5 tonnes");
    expect(after.match(/Available:/g)).toHaveLength(1);
    expect(materialStockAfterDraft(10, "0")).toBeUndefined();
    expect(materialStockAfterDraft(10, "not a number")).toBeUndefined();
    expect(materialStockAfterDraft(10, 1e10)).toBeUndefined();
  });

  it("replaces an edited consumption without changing saved stock", () => {
    expect(materialStockAfterDraft(10, 2.5, -2)).toBe(9.5);
    expect(materialStockAfterDraft(10, 2, -2)).toBe(10);
    expect(materialStockAfterDraft(10, 2.5, 2)).toBe(5.5);
  });

  it("uses all-time site balances and keeps configured units separate", () => {
    const db = createSeed("data:image/png;base64,demo");
    const site = db.projects[0].id;
    const stamp = "2026-01-01T00:00:00Z";
    db.transactions = [
      { id: "received", projectId: site, date: "2026-01-01", material: "Steel", type: "Received", quantity: 12, supplier: "", reference: "", vehicle: "", notes: "", area: "", legacyAreaMissing: false, createdAt: stamp, updatedAt: stamp },
      { id: "consumed", projectId: site, date: "2026-02-01", material: "Steel", type: "Consumed", quantity: 2, supplier: "", reference: "", vehicle: "", notes: "", area: "", legacyAreaMissing: false, createdAt: stamp, updatedAt: stamp },
    ];
    db.defaultTrackingEntries = [];
    expect(inventory(db, site).find((row) => row.material === "Steel")?.available).toBe(10);
    const definition = defaultMetricConfiguration(db, site, "steel");
    db.defaultTrackingEntries.push({
      id: "bags", projectId: site, metricId: "steel", date: "2026-03-01", createdAt: stamp, updatedAt: stamp,
      definition: { ...definition, parameters: definition.parameters.map((field) => field.id === "quantity" ? { ...field, unit: "bags" } : field) },
      values: { type: "Received", quantity: "15", date: "2026-03-01" },
    });
    const stock = recordedMaterialStock(db, site, "steel");
    expect(stock.find((row) => row.unit === "tonnes")?.available).toBe(10);
    expect(stock.find((row) => row.unit === "bags")?.available).toBe(15);
    expect(materialStockAfterDraft(10, 2.5, -2)).toBe(9.5);
    expect(materialStockAfterDraft(15, "2.5", 0, 1e12)).toBe(12.5);
  });
});
