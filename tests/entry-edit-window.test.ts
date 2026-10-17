import { describe, expect, it } from "vitest";
import {
  businessDay,
  earliestEntryDay,
  entryDeadline,
  entryDeadlineLabel,
  entryTimeError,
  entryWindowLocked,
  ENTRY_DATE_FIXED,
  ENTRY_LOCKED,
  ENTRY_WORK_DATES,
} from "@/lib/entry-edit-window";
import { readFileSync } from "node:fs";
const record = { date: "2026-10-16", entryCreatedAt: "2026-10-16T03:00:00Z" };
const expiry = Date.parse("2026-10-17T18:30:00Z");
describe("employee end-of-next-work-day deadline", () => {
  it.each([[expiry - 1, false], [expiry, true], [expiry + 1, true]] as const)(
    "strict IST midnight cutoff %s", (now, locked) => {
      expect(entryWindowLocked(record, now)).toBe(locked);
      expect(entryTimeError(record, record.date, now)).toBe(locked ? ENTRY_LOCKED : "");
      expect(entryTimeError(undefined, record.date, now)).toBe(locked ? ENTRY_WORK_DATES : "");
    },
  );
  it("uses the recorded work date even when timestamps are absent or manipulated", () => {
    expect(entryDeadline(record)).toBe(expiry);
    expect(entryDeadline({ ...record, entryCreatedAt: "2099-01-01", createdAt: "2099-01-01" })).toBe(expiry);
    expect(entryDeadline({ date: record.date, entryCreatedAt: null })).toBe(expiry);
    expect(entryWindowLocked(record, null)).toBe(true);
    expect(entryWindowLocked(record, Date.parse("2026-10-15T18:29:59Z"))).toBe(true);
  });
  it.each([undefined, "", "2026-02-30", "2026-10-16garbage"])("fails closed for missing/invalid work date %s", date => {
    expect(entryDeadline({ date })).toBeNull();
    expect(entryWindowLocked({ date }, expiry - 1)).toBe(true);
  });
  it("permits today and yesterday across the IST day boundary, never older/future dates", () => {
    expect(businessDay(Date.parse("2026-10-16T18:29:59Z"))).toBe("2026-10-16");
    const now = Date.parse("2026-10-16T18:30:00Z");
    expect(businessDay(now)).toBe("2026-10-17");
    expect(earliestEntryDay(now)).toBe("2026-10-16");
    for (const date of ["2026-10-16", "2026-10-17"]) expect(entryTimeError(undefined, date, now)).toBe("");
    for (const date of ["2026-10-15", "2026-10-18"]) expect(entryTimeError(undefined, date, now)).toBe(ENTRY_WORK_DATES);
  });
  it("cannot move an existing entry even to another currently allowed date", () => {
    expect(entryTimeError(record, "2026-10-17", expiry - 1)).toBe(ENTRY_DATE_FIXED);
    expect(entryTimeError(record, record.date, expiry - 1)).toBe("");
    // An already-open form is revalidated with current time at submission.
    expect(entryTimeError(record, record.date, expiry)).toBe(ENTRY_LOCKED);
  });
  it.each([
    ["2026-12-31", "2027-01-01T18:30:00Z"],
    ["2028-02-28", "2028-02-29T18:30:00Z"],
    ["2026-02-28", "2026-03-01T18:30:00Z"],
  ])("handles calendar rollover for %s", (date, deadline) => expect(entryDeadline({ date })).toBe(Date.parse(deadline)));
  it("shows the exact inclusive deadline and required locked wording", () => {
    const label = entryDeadlineLabel(record.date);
    expect(label).toContain("17 Oct 2026");
    expect(label).toMatch(/11:59:59\s*pm IST/i);
    expect(ENTRY_LOCKED).toBe("View only — contact your Super Admin for changes.");
  });
  it("retains actual-operation triggers, immutable stamps and attachment protection", () => {
    const original = readFileSync("supabase/migrations/20261016185659_employee_entry_edit_window.sql", "utf8");
    expect(original).toContain("after insert or update or delete");
    expect(original).toContain("new.entry_created_at:=old.entry_created_at");
    expect(original).toContain("is distinct from (excluded.status,excluded.notes,excluded.tracking_values)");
    expect(original).toContain("media_entry_window_open(name)");
    const sql = readFileSync("supabase/migrations/20261017060720_employee_work_date_deadline.sql", "utf8");
    expect(sql).toContain("checked_at timestamptz:=clock_timestamp()");
    expect(sql).toContain("private.entry_work_date_open(old.record_date,checked_at)");
    expect(sql).toContain("private.entry_work_date_open(new.record_date,checked_at)");
    expect(sql).toContain("private.entry_work_date_open(work_day,clock_timestamp())");
    expect(sql).toContain("not private.is_project_admin(site)");
  });
});
