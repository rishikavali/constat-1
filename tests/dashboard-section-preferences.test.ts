import { describe, expect, it } from "vitest";
import type { DashboardTotalOption } from "../src/lib/dashboard-totals";
import {
  dashboardSectionOptions, saveDashboardSectionChoice, visibleDashboardSectionIds,
  type DashboardSectionPreference,
} from "../src/lib/dashboard-section-preferences";

const options: DashboardTotalOption[] = [
  { id: "workforce:present", group: "Workforce", label: "Employees present", unit: "people" },
  { id: "work-item:earth", group: "Work Log", label: "Earth Work", unit: "m³" },
  { id: "machinery-usage:daily", group: "Machinery", label: "Machinery Usage · Today on site", unit: "machines" },
  { id: "daily:daily-work-notes", group: "Work Log", label: "Work Diary", unit: "" },
  { id: "diesel:filled", group: "Machinery", label: "Diesel filled", unit: "L" },
  { id: "machinery-usage:standing", group: "Machinery", label: "Machinery Usage · Site standing", unit: "hours / kilometres" },
];
const legacy = (selected: string[], updatedAt: string | null): DashboardSectionPreference => ({
  legacySelected: selected, updatedAt, dailySelected: null, dailyOffered: null,
  standingSelected: null, standingOffered: null,
});

describe("independent Dashboard section preferences", () => {
  it("offers only daily sources in Today on site and period sources in Site standing", () => {
    expect(dashboardSectionOptions(options, "daily").map(option => option.id)).toEqual([
      "workforce:present", "work-item:earth", "machinery-usage:daily", "daily:daily-work-notes",
    ]);
    expect(dashboardSectionOptions(options, "standing").map(option => option.id)).toEqual([
      "workforce:present", "work-item:earth", "diesel:filled", "machinery-usage:standing",
    ]);
    expect(visibleDashboardSectionIds(options, null, "daily").size).toBe(4);
    expect(visibleDashboardSectionIds(options, null, "standing").size).toBe(4);
  });

  it("enables options introduced after a nonempty legacy save without resetting other choices", () => {
    const old = legacy(["workforce:present", "work-item:earth", "diesel:filled"], "2026-11-09T12:00:00.000Z");
    expect([...visibleDashboardSectionIds(options, old, "daily")]).toEqual([
      "workforce:present", "work-item:earth", "machinery-usage:daily", "daily:daily-work-notes",
    ]);
    expect([...visibleDashboardSectionIds(options, old, "standing")]).toEqual([
      "workforce:present", "work-item:earth", "diesel:filled", "machinery-usage:standing",
    ]);
  });

  it("keeps an intentionally empty or ambiguous legacy selection off", () => {
    expect(visibleDashboardSectionIds(options, legacy([], "2026-11-09T12:00:00.000Z"), "daily").size).toBe(0);
    const ambiguous = legacy(["workforce:present"], "2026-11-10T23:00:00+05:30");
    expect([...visibleDashboardSectionIds(options, ambiguous, "daily")]).toEqual(["workforce:present"]);
    expect([...visibleDashboardSectionIds(options, legacy(["workforce:present"], null), "daily")]).toEqual(["workforce:present"]);
  });

  it("splits an old choice once, then saving Today on site leaves Site standing intact", () => {
    const old = legacy(["workforce:present", "work-item:earth", "diesel:filled"], "2026-11-09T12:00:00.000Z");
    const saved = saveDashboardSectionChoice(options, old, "daily", ["workforce:present", "daily:daily-work-notes"], "2026-11-10T18:00:00.000Z");
    expect([...visibleDashboardSectionIds(options, saved, "daily")]).toEqual(["workforce:present", "daily:daily-work-notes"]);
    expect([...visibleDashboardSectionIds(options, saved, "standing")]).toEqual([
      "workforce:present", "work-item:earth", "diesel:filled", "machinery-usage:standing",
    ]);
    expect(saved.dailyOffered).toContain("machinery-usage:daily");
    const refreshed = saveDashboardSectionChoice(options, saved, "standing", ["diesel:filled"], "2026-11-10T18:05:00.000Z");
    expect([...visibleDashboardSectionIds(options, refreshed, "daily")]).toEqual(["workforce:present", "daily:daily-work-notes"]);
    expect([...visibleDashboardSectionIds(options, refreshed, "standing")]).toEqual(["diesel:filled"]);
  });

  it("keeps deliberately disabled options off after refresh and future releases", () => {
    const saved = saveDashboardSectionChoice(options, null, "daily", ["workforce:present"], "2026-11-10T18:00:00.000Z");
    expect(saved.standingSelected).toEqual(["workforce:present", "work-item:earth", "diesel:filled", "machinery-usage:standing"]);
    expect([...visibleDashboardSectionIds(options, saved, "daily")]).toEqual(["workforce:present"]);
    const extended = [...options, { id: "work-item:new", group: "Work Log", label: "New work item", unit: "m³" }];
    // An entirely empty saved section stays empty as well.
    const empty = saveDashboardSectionChoice(options, saved, "daily", [], "2026-11-10T18:05:00.000Z");
    expect(visibleDashboardSectionIds(extended, empty, "daily").size).toBe(0);
    expect(visibleDashboardSectionIds(extended, saved, "daily").has("machinery-usage:daily")).toBe(false);
    expect(visibleDashboardSectionIds(extended, saved, "daily").has("work-item:new")).toBe(true);
    expect(visibleDashboardSectionIds(options.filter(option => option.id !== "workforce:present"), saved, "daily").size).toBe(0);
  });
});
