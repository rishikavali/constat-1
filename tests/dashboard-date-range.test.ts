import { describe, expect, it } from "vitest";
import {
  boundedDashboardRange,
  dashboardPresetRange,
  isCalendarDay,
  kolkataDay,
  readableDateValue,
  dateInputError,
} from "../src/lib/dashboard-date-range";

const today = "2026-10-13";
describe("dashboard paid-date boundary", () => {
  it("uses the Asia/Kolkata calendar day around midnight", () => {
    expect(kolkataDay("2026-10-10T18:29:59Z")).toBe("2026-10-10");
    expect(kolkataDay("2026-10-10T18:30:00Z")).toBe("2026-10-11");
    expect(kolkataDay("2026-10-10T23:45:00-07:00")).toBe("2026-10-11");
  });
  it("initializes Custom to the site's first paid date and today", () => {
    expect(dashboardPresetRange("Custom", "2026-10-10", today)).toEqual({
      from: "2026-10-10",
      to: today,
    });
  });
  it("clamps both presets for a recently paid site", () => {
    for (const preset of ["7 days", "30 days"])
      expect(dashboardPresetRange(preset, "2026-10-11", today)).toEqual({
        from: "2026-10-11",
        to: today,
      });
    expect(dashboardPresetRange("7 days", "2026-09-01", today).from).toBe(
      "2026-10-07",
    );
    expect(dashboardPresetRange("30 days", "2026-09-01", today).from).toBe(
      "2026-09-14",
    );
  });
  it("normalizes an earlier or empty saved range before calculations", () => {
    expect(
      boundedDashboardRange("2020-01-01", "2020-01-31", "2026-10-11", today),
    ).toEqual({ from: "2026-10-11", to: "2026-10-11" });
    expect(boundedDashboardRange("", "", "2026-10-11", today)).toEqual({
      from: "2026-10-11",
      to: today,
    });
  });
  it("recalculates the limit for another site and keeps To on or after From", () => {
    expect(
      boundedDashboardRange("2026-10-10", today, "2026-10-11", today).from,
    ).toBe("2026-10-11");
    expect(
      boundedDashboardRange("2026-10-12", "2026-10-10", "2026-10-11", today),
    ).toEqual({ from: "2026-10-12", to: "2026-10-12" });
  });
  it("caps future and saved ranges at today, including the reported dates", () => {
    expect(
      boundedDashboardRange("2025-09-04", "2027-04-01", "2026-09-30", today),
    ).toEqual({ from: "2026-09-30", to: today });
    expect(
      boundedDashboardRange("2027-04-01", "2025-09-04", "2026-09-30", today),
    ).toEqual({ from: today, to: today });
    expect(
      boundedDashboardRange("2025-09-04", "2027-04-01", null, today),
    ).toEqual({ from: "2025-09-04", to: today });
  });
  it("validates typed and pasted dates against both bounds before committing", () => {
    expect(
      dateInputError(readableDateValue("4 Sep 2025"), "2026-09-30", today),
    ).toMatch(/or later/);
    expect(
      dateInputError(readableDateValue("1 Apr 2027"), "2026-09-30", today),
    ).toMatch(/or earlier/);
    expect(
      dateInputError(readableDateValue("1 Oct 2026"), "2026-09-30", today),
    ).toBeNull();
    expect(readableDateValue("1 Oct 202")).toBeNull();
    expect(readableDateValue("31 Sep 2026")).toBeNull();
    expect(dateInputError("2026-10-01", "2026-10-02", today)).toMatch(
      /or later/,
    );
  });
  it("keeps valid demo dates without requiring a payment", () => {
    expect(boundedDashboardRange("2025-01-01", today, null, today).from).toBe(
      "2025-01-01",
    );
    expect(dashboardPresetRange("Custom", null, today)).toEqual({
      from: today,
      to: today,
    });
  });
  it("rejects impossible and malformed saved dates", () => {
    expect(isCalendarDay("2026-02-30")).toBe(false);
    expect(isCalendarDay("2026-2-01")).toBe(false);
    expect(
      boundedDashboardRange("not a date", "2026-02-30", "2026-10-11", today),
    ).toEqual({ from: "2026-10-11", to: today });
  });
});
