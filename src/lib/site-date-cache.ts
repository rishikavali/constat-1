import { isCalendarDay, kolkataDay } from "./dashboard-date-range";

type State = {
  status: "idle" | "loading" | "ready" | "error";
  minimumDate: string | null;
  error: string | null;
};
export const idleSiteDate: State = {
  status: "idle",
  minimumDate: null,
  error: null,
};
type Entry = { state: State; loadedAt: number; pending?: Promise<void> };

/** Dates only, scoped to account/company/site. No tokens or durable storage. */
export class SiteDateCache {
  private entries = new Map<string, Entry>();
  private listeners = new Map<string, Set<() => void>>();
  constructor(private ttl = 15 * 60_000) {}
  snapshot(key: string): State {
    return this.entries.get(key)?.state ?? idleSiteDate;
  }
  subscribe(key: string, listener: () => void) {
    const set = this.listeners.get(key) ?? new Set();
    set.add(listener);
    this.listeners.set(key, set);
    return () => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(key);
    };
  }
  accept(key: string, date: unknown): boolean {
    if (!key || typeof date !== "string" || !isCalendarDay(date) || date > kolkataDay())
      return false;
    const current = this.entries.get(key);
    if (current?.state.status === "ready" && current.state.minimumDate === date) {
      current.loadedAt = Date.now();
      return true;
    }
    this.entries.set(key, {
      state: { status: "ready", minimumDate: date, error: null },
      loadedAt: Date.now(),
    });
    this.notify(key);
    return true;
  }
  load(key: string, read: () => Promise<string>, force = false): Promise<void> {
    const existing = this.entries.get(key);
    if (existing?.pending) return existing.pending;
    if (
      !force &&
      (existing?.state.status === "error" ||
        (existing?.state.status === "ready" &&
          Date.now() - existing.loadedAt < this.ttl))
    )
      return Promise.resolve();
    const entry: Entry = {
      state: { status: "loading", minimumDate: null, error: null },
      loadedAt: 0,
    };
    entry.pending = Promise.resolve()
      .then(read)
      .then((date) => {
        if (!isCalendarDay(date) || date > kolkataDay())
          throw new Error(
            "The site's verified paid start date is unavailable.",
          );
        entry.loadedAt = Date.now();
        entry.state = { status: "ready", minimumDate: date, error: null };
      })
      .catch((error) => {
        entry.state = {
          status: "error",
          minimumDate: null,
          error:
            error instanceof Error
              ? error.message
              : "Site dates could not be loaded.",
        };
      })
      .finally(() => {
        entry.pending = undefined;
        this.notify(key);
      });
    this.entries.set(key, entry);
    this.notify(key);
    return entry.pending;
  }
  private notify(key: string) {
    this.listeners.get(key)?.forEach((listener) => listener());
  }
}

export function siteDateKey(
  actorId: string,
  companyId: string,
  projectId: string,
) {
  return actorId && companyId && projectId
    ? JSON.stringify([actorId, companyId, projectId])
    : "";
}

export function siteDateAvailability(mode: string, key: string, state: State) {
  if (mode === "demo")
    return { ready: true, minimumDate: null, loading: false, error: null };
  if (mode !== "supabase" || !key)
    return { ready: false, minimumDate: null, loading: true, error: null };
  const ready = state.status === "ready" && !!state.minimumDate;
  const error =
    state.status === "error"
      ? state.error
      : state.status === "ready" && !ready
        ? "The site's verified paid start date is unavailable."
        : null;
  return {
    ready,
    minimumDate: ready ? state.minimumDate : null,
    loading: !ready && !error,
    error,
  };
}
