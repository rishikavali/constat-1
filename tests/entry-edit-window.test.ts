import { describe, expect, it } from "vitest";
import {
  businessDay,
  entryDeadline,
  entryTimeError,
  entryWindowLocked,
  ENTRY_DATE_FIXED,
  ENTRY_LOCKED,
  ENTRY_TODAY_ONLY,
} from "@/lib/entry-edit-window";
import { readFileSync } from "node:fs";
const stamp = "2026-10-15T18:00:00.000Z";
const record = {
  entryCreatedAt: stamp,
  createdAt: "2099-01-01T00:00:00Z",
  date: "2026-10-15",
};
const expiry = Date.parse(stamp) + 86_400_000;
describe("employee entry window", () => {
  it.each([
    [expiry - 1, false],
    [expiry, true],
    [expiry + 1, true],
  ] as const)("strict deadline %s", (now, locked) =>
    expect(entryWindowLocked(record, now)).toBe(locked),
  );
  it("uses original trusted creation, never updated/client timestamps", () => {
    expect(
      entryDeadline({ ...record, updatedAt: "2099-01-01" } as typeof record),
    ).toBe(expiry);
    expect(entryWindowLocked({ createdAt: stamp }, expiry - 1)).toBe(true);
    expect(entryWindowLocked({ entryCreatedAt: null }, expiry - 1)).toBe(true);
    expect(entryWindowLocked(record, null)).toBe(true);
    expect(entryWindowLocked(record, Date.parse(stamp) - 1)).toBe(true);
  });
  it("enforces the IST work date across UTC midnight boundaries", () => {
    expect(businessDay(Date.parse("2026-10-16T18:29:59Z"))).toBe("2026-10-16");
    expect(businessDay(Date.parse("2026-10-16T18:30:00Z"))).toBe("2026-10-17");
    const now = Date.parse("2026-10-16T19:00:00Z");
    expect(entryTimeError(undefined, "2026-10-17", now)).toBe("");
    expect(entryTimeError(undefined, "2026-10-16", now)).toBe(ENTRY_TODAY_ONLY);
    expect(entryTimeError(undefined, "2026-10-18", now)).toBe(ENTRY_TODAY_ONLY);
  });
  it("permits an unchanged previous work date inside 24 hours and rejects moving it", () => {
    expect(entryTimeError(record, record.date, expiry - 1)).toBe("");
    expect(entryTimeError(record, "2026-10-16", expiry - 1)).toBe(
      ENTRY_DATE_FIXED,
    );
    expect(entryTimeError(record, record.date, expiry)).toBe(ENTRY_LOCKED);
  });
  it("keeps validation on the database's actual upsert operation and media writes", () => {
    const sql = readFileSync(
      "supabase/migrations/20261016185659_employee_entry_edit_window.sql",
      "utf8",
    );
    expect(sql).toContain("after insert or update or delete");
    expect(sql).toContain("new.entry_created_at:=old.entry_created_at");
    expect(sql).toContain(
      "private.entry_window_open(old.entry_created_at,clock_timestamp())",
    );
    expect(sql).toContain(
      "is distinct from (excluded.status,excluded.notes,excluded.tracking_values)",
    );
    expect(sql).toContain("media_entry_window_open(name)");
  });
});
