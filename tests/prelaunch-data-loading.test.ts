import { afterEach, describe, expect, it, vi } from "vitest";
import { readAllRows } from "../src/lib/supabase/read-all";
import { today } from "../src/lib/format";
import { readFileSync } from "node:fs";

describe("complete cloud history", () => {
  it("loads more than the API cap without losing zeroes or older material receipts", async () => {
    const source = Array.from({ length: 1207 }, (_, i) => ({ id: String(i), quantity: i === 1206 ? 100 : 0 }));
    const fetchPage = vi.fn(async (from: number, to: number) => ({ data: source.slice(from, to + 1), count: source.length, error: null }));
    const result = await readAllRows(fetchPage);
    expect(result.data).toEqual(source);
    expect(result.data.reduce((sum, row) => sum + row.quantity, 0)).toBe(100);
    expect(fetchPage.mock.calls).toEqual([[0, 499], [500, 999], [1000, 1499]]);
  });
  it("honours a server page cap smaller than the requested range", async () => {
    const source = Array.from({ length: 7 }, (_, i) => ({ id: String(i) }));
    expect((await readAllRows(async from => ({ data: source.slice(from, from + 2), count: 7, error: null }))).data).toEqual(source);
  });
  it("never publishes partial records after a later page fails", async () => {
    const page = vi.fn().mockResolvedValueOnce({ data: [{ id: "a" }], count: 2, error: null })
      .mockResolvedValueOnce({ data: null, count: null, error: { message: "Offline" } });
    await expect(readAllRows(page)).rejects.toThrow("Offline");
  });
  it("rejects changed counts, duplicates and incomplete responses", async () => {
    for (const second of [
      { data: [{ id: "b" }], count: 3, error: null },
      { data: [{ id: "a" }], count: 2, error: null },
      { data: [], count: 2, error: null },
    ]) {
      const page = vi.fn().mockResolvedValueOnce({ data: [{ id: "a" }], count: 2, error: null }).mockResolvedValueOnce(second);
      await expect(readAllRows(page)).rejects.toThrow(/Retry/);
    }
  });
  it("returns a genuinely empty result", async () => {
    expect((await readAllRows(async () => ({ data: [], count: 0, error: null }))).data).toEqual([]);
  });
  it("paginates every site-domain table with its existing site filters", () => {
    const store = readFileSync("src/components/store.tsx", "utf8");
    for (const table of ["machines", "technical_employees", "technical_attendance", "labour_attendance", "custom_tracking_definitions", "custom_tracking_entries", "default_tracking_entries", "material_transactions", "store_items", "store_usage", "concrete_consumption", "diesel_logs", "account_entries", "site_issues", "work_activities", "work_logs"]) {
      expect(store).toMatch(new RegExp(`readAllRows\\(\\(from, to\\) => (?:\\{\\s*const entries = )?supabase\\s*\\.from\\("${table}"\\)[\\s\\S]*?\\.eq\\("project_id", projectId\\)[\\s\\S]*?\\.order\\("id"\\)\\.range\\(from, to\\)`));
    }
  });
});

describe("business-day defaults", () => {
  afterEach(() => vi.useRealTimers());
  it("switches the entry and expense default at IST midnight, not device midnight", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-17T18:29:59.999Z"));
    expect(today()).toBe("2026-10-17");
    vi.setSystemTime(new Date("2026-10-17T18:30:00Z"));
    expect(today()).toBe("2026-10-18");
  });
});
