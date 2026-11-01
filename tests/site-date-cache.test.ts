import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SiteDateCache,
  siteDateKey,
  siteDateAvailability,
  idleSiteDate,
} from "../src/lib/site-date-cache";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-13T10:00:00Z"));
});
afterEach(() => vi.useRealTimers());
describe("paid site date loading and cache", () => {
  it("accepts a verified access response without fetching and updates a changed boundary", async () => {
    const cache = new SiteDateCache();
    const read = vi.fn(async () => "2026-09-30");
    expect(cache.accept("account:site", "2026-09-24")).toBe(true);
    await cache.load("account:site", read);
    expect(read).not.toHaveBeenCalled();
    expect(cache.snapshot("account:site").minimumDate).toBe("2026-09-24");
    expect(cache.accept("account:site", "2026-10-01")).toBe(true);
    expect(cache.snapshot("account:site").minimumDate).toBe("2026-10-01");
  });
  it("keeps invalid access responses closed for the authenticated fallback", async () => {
    const cache = new SiteDateCache();
    expect(cache.accept("account:site", null)).toBe(false);
    expect(cache.accept("account:site", "2026-10-14")).toBe(false);
    expect(cache.snapshot("account:site")).toBe(idleSiteDate);
    await cache.load("account:site", async () => "2026-09-30");
    expect(cache.snapshot("account:site").minimumDate).toBe("2026-09-30");
  });
  it("does not let a slower fallback replace a newer verified access response", async () => {
    const cache = new SiteDateCache();
    const wait = deferred<string>();
    const pending = cache.load("account:site", () => wait.promise);
    expect(cache.accept("account:site", "2026-10-01")).toBe(true);
    wait.resolve("2026-09-30");
    await pending;
    expect(cache.snapshot("account:site").minimumDate).toBe("2026-10-01");
  });
  it("shares a pending request and stable snapshot instead of refetching on renders", async () => {
    const cache = new SiteDateCache(),
      wait = deferred<string>(),
      read = vi.fn(() => wait.promise);
    const first = cache.load("site-a", read),
      second = cache.load("site-a", read, true);
    expect(first).toBe(second);
    expect(cache.snapshot("site-a")).toBe(cache.snapshot("site-a"));
    await Promise.resolve();
    expect(read).toHaveBeenCalledTimes(1);
    wait.resolve("2026-09-30");
    await first;
    const snapshot = cache.snapshot("site-a");
    for (let i = 0; i < 5; i++) await cache.load("site-a", read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(cache.snapshot("site-a")).toBe(snapshot);
    expect(snapshot.minimumDate).toBe("2026-09-30");
  });
  it("refreshes an expired result on re-entry without starting duplicate reads", async () => {
    const cache = new SiteDateCache(1000),
      read = vi.fn(async () => "2026-09-30");
    await cache.load("a", read);
    vi.advanceTimersByTime(1001);
    await Promise.all([cache.load("a", read), cache.load("a", read)]);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("never shows the previous site's limit while another site loads or completes first", async () => {
    const cache = new SiteDateCache(),
      a = deferred<string>(),
      b = deferred<string>();
    const pendingA = cache.load("a", () => a.promise),
      pendingB = cache.load("b", () => b.promise);
    expect(cache.snapshot("b").minimumDate).toBeNull();
    b.resolve("2026-10-10");
    await pendingB;
    a.resolve("2026-09-30");
    await pendingA;
    expect(cache.snapshot("b").minimumDate).toBe("2026-10-10");
    expect(cache.snapshot("a").minimumDate).toBe("2026-09-30");
    expect(cache.snapshot("not-yet-selected")).toBe(idleSiteDate);
  });
  it("keeps errors closed until explicit Retry and coalesces retry clicks", async () => {
    const cache = new SiteDateCache(),
      read = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(new Error("Unavailable"))
        .mockResolvedValue("2026-09-30");
    await cache.load("a", read);
    expect(cache.snapshot("a")).toMatchObject({
      status: "error",
      minimumDate: null,
    });
    await cache.load("a", read);
    expect(read).toHaveBeenCalledTimes(1);
    await Promise.all([
      cache.load("a", read, true),
      cache.load("a", read, true),
    ]);
    expect(read).toHaveBeenCalledTimes(2);
    expect(cache.snapshot("a")).toMatchObject({
      status: "ready",
      minimumDate: "2026-09-30",
    });
  });
  it("rejects missing or future verified dates instead of enabling an unrestricted paid range", async () => {
    for (const value of ["", "2027-04-01", "2026-02-30"]) {
      const cache = new SiteDateCache();
      await cache.load("a", async () => value);
      expect(cache.snapshot("a")).toMatchObject({
        status: "error",
        minimumDate: null,
      });
    }
  });
  it("caches the bounded legacy response without confusing it with unrestricted demo dates", async () => {
    const cache = new SiteDateCache();
    const read = vi.fn(async () => "2026-09-24");
    await cache.load("legacy-site", read);
    await cache.load("legacy-site", read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(
      siteDateAvailability(
        "supabase",
        "legacy-site",
        cache.snapshot("legacy-site"),
      ),
    ).toEqual({
      ready: true,
      minimumDate: "2026-09-24",
      loading: false,
      error: null,
    });
  });
  it("scopes results to account, company and site", () => {
    expect(siteDateKey("one", "company-a", "site-a")).not.toBe(
      siteDateKey("two", "company-a", "site-a"),
    );
    expect(siteDateKey("one", "company-a", "site-a")).not.toBe(
      siteDateKey("one", "company-b", "site-a"),
    );
    expect(siteDateKey("", "company-a", "site-a")).toBe("");
  });
  it("permits only actual demo mode to bypass the paid minimum", () => {
    const cached = {
      status: "ready" as const,
      minimumDate: "2026-09-30",
      error: null,
    };
    expect(siteDateAvailability("loading", "a", cached)).toMatchObject({
      ready: false,
      loading: true,
      minimumDate: null,
    });
    expect(siteDateAvailability("supabase", "", cached).ready).toBe(false);
    expect(siteDateAvailability("supabase", "a", idleSiteDate).ready).toBe(
      false,
    );
    expect(siteDateAvailability("demo", "", idleSiteDate)).toMatchObject({
      ready: true,
      minimumDate: null,
    });
    expect(
      siteDateAvailability("supabase", "a", { ...cached, minimumDate: null }),
    ).toMatchObject({ ready: false, error: expect.any(String) });
  });
});
