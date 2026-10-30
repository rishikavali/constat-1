import { describe, expect, it } from "vitest";
import { graphicForItem } from "@/lib/motion-graphic-identity";

describe("motion graphic selection", () => {
  it("reserves specialised graphics for stable fixed functions", () => {
    expect(graphicForItem({ source: "fixed", id: "attendance" })).toBe("attendance");
    expect(graphicForItem({ source: "fixed", id: "machinery" })).toBe("machinery");
  });

  it("uses the neutral graphic for configurable and custom items, regardless of their names", () => {
    for (const id of ["materials", "work-activity", "custom-metric", "Attendance", "Machinery"]) {
      expect(graphicForItem({ source: "variable", id })).toBe("universal");
    }
  });

  it("falls back to the neutral graphic for an unexpected runtime identifier", () => {
    expect(graphicForItem({ source: "fixed", id: "unknown" } as never)).toBe("universal");
  });
});
