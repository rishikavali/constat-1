import { describe, expect, it } from "vitest";
import { dailyReportPreviewHref, dashboardReportHref, datedWorkItemHref, reportDateStorageKey, reportLinkedDate, storedReportDate } from "@/lib/daily-report-navigation";

describe("Daily report navigation", () => {
  it("opens the existing report area with a day scoped to the linked site", () => {
    const url = new URL(dailyReportPreviewHref("site-a", "2026-11-09"), "https://example.test");
    expect(url.pathname + url.hash).toBe("/data#reports");
    expect(reportLinkedDate(url.searchParams, "site-a")).toBe("2026-11-09");
    expect(reportLinkedDate(url.searchParams, "site-b")).toBeNull();
  });

  it("keeps browser-session dates separate by account and site", () => {
    const siteA = reportDateStorageKey("demo", "person-a", "site-a");
    expect(siteA).not.toBe(reportDateStorageKey("demo", "person-a", "site-b"));
    expect(siteA).not.toBe(reportDateStorageKey("demo", "person-b", "site-a"));
    expect(storedReportDate({ getItem: key => key === siteA ? "2026-11-09" : null }, siteA, "2026-11-10"))
      .toBe("2026-11-09");
    expect(storedReportDate({ getItem: () => "2026-11-31" }, siteA, "2026-11-10"))
      .toBe("2026-11-10");
  });

  it("returns to the dated Dashboard and filters only a matching site's work item", () => {
    const dashboard = dashboardReportHref("site-a", "2026-11-09");
    const item = datedWorkItemHref("/custom-tracking/earth-work", "site-a", "2026-11-09");
    expect(dashboard).toBe("/dashboard?tab=daily-report&reportSite=site-a&reportDate=2026-11-09");
    expect(item).toBe("/custom-tracking/earth-work?reportSite=site-a&reportDate=2026-11-09");
    expect(reportLinkedDate(new URL(item, "https://example.test").searchParams, "site-a"))
      .toBe("2026-11-09");
    expect(reportLinkedDate(new URL(item, "https://example.test").searchParams, "site-b"))
      .toBeNull();
    expect(reportLinkedDate(new URLSearchParams("reportSite=site-a&reportDate=2026-11-31"), "site-a"))
      .toBeNull();
  });
});
