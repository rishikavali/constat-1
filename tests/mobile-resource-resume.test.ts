import { describe, expect, it, vi } from "vitest";
import { onResourceResume } from "../mobile/src/resource-resume";
import { ResourceCache } from "../mobile/src/resource-cache";

function lifecycle(currentState = "active") {
  const listeners = new Set<(state: string) => void>();
  return { currentState,
    addEventListener: (_event: "change", listener: (state: string) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
    emit(state: string) { this.currentState = state; listeners.forEach(listener => listener(state)); },
  };
}

describe("tracking refresh on mobile resume", () => {
  it("refreshes once after backgrounding and cleans up disabled or unmounted reads", () => {
    const app = lifecycle();
    const refresh = vi.fn();
    const stop = onResourceResume(app, refresh);
    app.emit("inactive"); app.emit("active");
    expect(refresh).not.toHaveBeenCalled();
    app.emit("background"); app.emit("inactive"); app.emit("active"); app.emit("active");
    expect(refresh).toHaveBeenCalledTimes(1);
    stop();
    app.emit("background"); app.emit("active");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes a read mounted while the app is already backgrounded", () => {
    const app = lifecycle("background");
    const refresh = vi.fn();
    onResourceResume(app, refresh);
    app.emit("active");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("replaces a recently cached directory with changed grants on resume", async () => {
    const path = "/v1/sites/test/metrics";
    const fetch = vi.fn(async () => ["steel"]);
    const cache = new ResourceCache(fetch);
    cache.prime(path, ["attendance"]);
    expect(await cache.read(path)).toEqual(["attendance"]);
    const app = lifecycle();
    let refreshed: Promise<unknown> | undefined;
    onResourceResume(app, () => { refreshed = cache.read(path, true); });
    app.emit("background"); app.emit("active");
    await refreshed;
    expect(cache.snapshot(path).data).toEqual(["steel"]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("marks hidden reads stale and prevents a pre-resume response restoring old permissions", async () => {
    const path = "/v1/sites/test/metrics";
    const responses: ((data: unknown) => void)[] = [];
    const cache = new ResourceCache(() => new Promise(resolve => responses.push(resolve)));
    const unsubscribe = cache.subscribe(path, () => {});
    cache.prime(path, ["attendance"]);
    const oldRequest = cache.read(path, true);
    cache.invalidate(key => key === path, () => true);
    expect(cache.snapshot(path).data).toEqual(["attendance"]);
    const reopened = cache.read(path);
    responses[0](["attendance", "steel"]);
    await expect(oldRequest).rejects.toThrow(/out of date/);
    responses[1]([]);
    await reopened;
    expect(cache.snapshot(path).data).toEqual([]);
    unsubscribe();
  });
});
