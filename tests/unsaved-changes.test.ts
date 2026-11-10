import { describe, expect, it } from "vitest";
import { attendanceChanged, sameAccessIds, sameDraft } from "../src/lib/unsaved-changes";

describe("unsaved form comparisons", () => {
  it("ignores grant ordering and recognizes reverted access changes", () => {
    expect(sameAccessIds(["labour", "attendance"], ["attendance", "labour"])).toBe(true);
    expect(sameAccessIds(["attendance"], ["attendance", "labour"])).toBe(false);
  });

  it("compares attendance marks, notes and additional fields against saved values", () => {
    const saved = [{ employeeId: "one", status: "Present" as const, notes: "ready", trackingValues: { hours: "0", checked: false } }];
    expect(attendanceChanged({}, saved)).toBe(false);
    expect(attendanceChanged({ one: { status: "Present", notes: "ready", trackingValues: { checked: false, hours: "0", optional: "" } } }, saved)).toBe(false);
    expect(attendanceChanged({ one: { status: "Absent", notes: "ready", trackingValues: { hours: "0", checked: false } } }, saved)).toBe(true);
    expect(attendanceChanged({ one: { status: "Present", notes: "changed", trackingValues: { hours: "0", checked: false } } }, saved)).toBe(true);
    expect(attendanceChanged({ one: { status: "Present", notes: "ready", trackingValues: { hours: "1", checked: false } } }, saved)).toBe(true);
    expect(attendanceChanged({ two: { status: "Present", notes: "" } }, saved)).toBe(true);
  });

  it("detects diary text, photo and caption changes, and clears after reverting", () => {
    const opened = { date: "2026-11-10", lines: ["Excavation"], remarks: "", extra: { progress: "0" },
      photos: [{ id: "photo", path: "/sample.jpg", caption: "Pier footing" }] };
    expect(sameDraft(opened, { ...opened, photos: [{ ...opened.photos[0] }] })).toBe(true);
    expect(sameDraft(opened, { ...opened, photos: [{ ...opened.photos[0], caption: "Changed" }] })).toBe(false);
    expect(sameDraft(opened, { ...opened, photos: [] })).toBe(false);
    expect(sameDraft(opened, { ...opened, lines: ["Excavation", "PCC"] })).toBe(false);
    expect(sameDraft(opened, { ...opened, extra: { progress: "1" } })).toBe(false);
  });
});
