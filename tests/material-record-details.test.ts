import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RecordTimestamps } from "@/components/record-view-actions";
import { MaterialRecordDetails } from "@/components/material-record-details";

describe("material record details", () => {
  it("keeps the saved unit with quantity and hides empty optional and duplicate audit rows", () => {
    const html = renderToStaticMarkup(createElement(Fragment, null, createElement(MaterialRecordDetails, {
      date: "2026-11-08", type: "Consumed", quantity: "2.5", unit: "running ft",
      supplier: "", reference: "", notes: "", additional: [{ label: "Vehicle", value: "" }],
    }), createElement(RecordTimestamps, { record: {
      createdAt: "2026-11-08T10:00:00.000Z", updatedAt: "2026-11-08T10:00:00.000Z",
    } })));
    expect(html).toContain('Quantity</dt><dd class="material-record-quantity"><span>2.5</span><span>running ft</span>');
    expect(html).not.toContain("<dt>Unit</dt>");
    expect(html).not.toContain("Supplier</dt>");
    expect(html).not.toContain("Vehicle</dt>");
    expect(html).not.toContain("Last updated");
    expect(html.match(/Created /g)).toHaveLength(1);
    expect(html).not.toContain("<summary>Record history</summary>");
  });

  it("retains populated receipt, notes and legacy fields in their appropriate sections", () => {
    const html = renderToStaticMarkup(createElement(Fragment, null, createElement(MaterialRecordDetails, {
      date: "2026-11-08", type: "Received", quantity: "12.25", unit: "m³",
      supplier: "A supplier", reference: "INV-12", notes: "Long saved note\nSecond line",
      additional: [{ label: "Vehicle", value: "KA-01" }, { label: "Consumption area", value: "Foundation" }],
    }), createElement(RecordTimestamps, { record: {
      createdAt: "2026-11-08T10:00:00.000Z", updatedAt: "2026-11-09T10:00:00.000Z",
    } })));
    for (const saved of ["12.25", "m³", "A supplier", "INV-12", "Long saved note", "KA-01", "Foundation", "Additional saved details", "Last updated"])
      expect(html).toContain(saved);
  });
});
