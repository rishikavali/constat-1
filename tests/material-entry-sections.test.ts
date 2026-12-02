import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MaterialEntrySections } from "@/components/material-entry-sections";

const fields = ["date", "type", "quantity", "supplier", "reference", "notes", "custom"].map((id) => ({
  id,
  node: createElement("label", null, id),
}));

describe("material entry fields", () => {
  it("shows receipt fields and notes directly without disclosure controls", () => {
    const html = renderToStaticMarkup(createElement(MaterialEntrySections, { fields, type: "Received" }));
    for (const id of ["date", "type", "quantity", "supplier", "reference", "notes", "custom"])
      expect(html).toContain(`<label>${id}</label>`);
    expect(html).not.toContain("<details");
    expect(html).not.toContain("<summary");
  });

  it("omits receipt fields for consumption while retaining notes and custom fields", () => {
    const html = renderToStaticMarkup(createElement(MaterialEntrySections, { fields, type: "Consumed" }));
    expect(html).not.toContain("<label>supplier</label>");
    expect(html).not.toContain("<label>reference</label>");
    expect(html).toContain("<label>notes</label>");
    expect(html).toContain("<label>custom</label>");
  });
});
