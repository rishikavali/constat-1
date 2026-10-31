import { describe, expect, it } from "vitest";
import { parseReportingPeriod, reportingRange, selectedReportingRange } from "../src/lib/reporting-period";

describe("shared reporting period", () => {
  it("restores only valid saved selections", () => {
    expect(parseReportingPeriod('{"preset":"Custom","from":"2026-10-05","to":"2026-10-05"}'))
      .toEqual({ preset: "Custom", from: "2026-10-05", to: "2026-10-05" });
    expect(parseReportingPeriod('{"preset":"Custom","from":"2026-02-30","to":"2026-10-05"}'))
      .toEqual({ preset: "Today" });
    expect(parseReportingPeriod('{"preset":"Custom","from":"2026-10-06","to":"2026-10-05"}'))
      .toEqual({ preset: "Today" });
    expect(parseReportingPeriod("invalid")).toEqual({ preset: "Today" });
  });

  it("keeps explicit custom dates fixed while presets follow the Kolkata day", () => {
    const custom = { preset: "Custom" as const, from: "2026-10-05", to: "2026-10-05" };
    expect(reportingRange(custom, "2026-10-31", null)).toEqual({ from: "2026-10-05", to: "2026-10-05" });
    expect(reportingRange(custom, "2026-11-01", null)).toEqual({ from: "2026-10-05", to: "2026-10-05" });
    expect(reportingRange({ preset: "Today" }, "2026-10-31", null)).toEqual({ from: "2026-10-31", to: "2026-10-31" });
    expect(reportingRange({ preset: "Today" }, "2026-11-01", null)).toEqual({ from: "2026-11-01", to: "2026-11-01" });
    expect(reportingRange({ preset: "30 days" }, "2026-11-01", null)).toEqual({ from: "2026-10-03", to: "2026-11-01" });
  });

  it("applies a site's paid boundary without changing the saved selection", () => {
    const custom = { preset: "Custom" as const, from: "2026-10-05", to: "2026-10-25" };
    const effective = reportingRange(custom, "2026-10-31", "2026-10-20");
    expect(effective).toEqual({ from: "2026-10-20", to: "2026-10-25" });
    expect(selectedReportingRange(custom, effective))
      .toEqual({ from: "2026-10-05", to: "2026-10-25" });
    expect(custom.from).toBe("2026-10-05");
    expect(reportingRange(custom, "2026-10-31", null))
      .toEqual({ from: "2026-10-05", to: "2026-10-25" });
    const beforeBoundary = { preset: "Custom" as const, from: "2026-10-05", to: "2026-10-10" };
    expect(reportingRange(beforeBoundary, "2026-10-31", "2026-10-20"))
      .toEqual({ from: "2026-10-20", to: "2026-10-10" });
    expect(selectedReportingRange(beforeBoundary, reportingRange(beforeBoundary, "2026-10-31", "2026-10-20")))
      .toEqual({ from: "2026-10-05", to: "2026-10-10" });
    expect(reportingRange({ preset: "All time" }, "2026-10-31", "2026-10-20"))
      .toEqual({ from: "2026-10-20", to: "" });
  });
});
