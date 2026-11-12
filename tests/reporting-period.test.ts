import { describe, expect, it } from "vitest";
import { dashboardStandingRange, mobileReportingLabel, parseDashboardStandingPeriod, parseReportingPeriod, reportingRange, selectedReportingRange } from "../src/lib/reporting-period";

describe("shared reporting period", () => {
  it("keeps the Dashboard-only All time default inclusive with an explicit today end", () => {
    expect(parseDashboardStandingPeriod(null)).toEqual({ preset: "All time" });
    expect(parseDashboardStandingPeriod('{"preset":"30 days"}')).toEqual({ preset: "30 days" });
    expect(parseDashboardStandingPeriod("invalid")).toEqual({ preset: "All time" });
    expect(parseDashboardStandingPeriod('{"preset":"Since site start"}')).toEqual({ preset: "All time" });
    expect(parseReportingPeriod('{"preset":"Since site start"}')).toEqual({ preset: "Today" });
    expect(reportingRange({ preset: "Since site start" }, "2026-11-10", "2026-07-13"))
      .toEqual({ from: "2026-07-13", to: "2026-11-10" });
    expect(dashboardStandingRange({ preset: "All time" }, "2026-11-10", "2026-07-13"))
      .toEqual({ from: "2026-07-13", to: "2026-11-10" });
    expect(mobileReportingLabel({ preset: "Since site start" }, { from: "2026-07-13", to: "2026-11-10" }))
      .toBe("Since site start · 13 Jul – 10 Nov 2026");
  });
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

  it("formats the mobile control without closing All time or dropping cross-year context", () => {
    expect(mobileReportingLabel({ preset: "Today" }, { from: "2026-11-02", to: "2026-11-02" }))
      .toBe("Today · 2 Nov 2026");
    expect(mobileReportingLabel({ preset: "30 days" }, { from: "2026-10-04", to: "2026-11-02" }))
      .toBe("30 days · 4 Oct – 2 Nov 2026");
    expect(mobileReportingLabel({ preset: "Custom", from: "2025-12-20", to: "2026-01-04" }, { from: "2025-12-20", to: "2026-01-04" }))
      .toBe("Custom · 20 Dec 2025 – 4 Jan 2026");
    expect(mobileReportingLabel({ preset: "All time" }, { from: "2026-01-01", to: "" }))
      .toBe("All time");
    expect(mobileReportingLabel({ preset: "All time" }, { from: "2026-01-01", to: "2026-11-02" }, true))
      .toBe("All time · 1 Jan – 2 Nov 2026");
  });
});
