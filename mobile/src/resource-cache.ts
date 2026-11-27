export type ResourceSnapshot = { data?: unknown; error?: string };
type Entry = { snapshot: ResourceSnapshot; checkedAt: number; pending?: Promise<unknown> };

const empty: ResourceSnapshot = {};
const freshFor = 8_000;
const keepFor = 120_000;
const maxEntries = 64;

/** An in-memory cache owned by exactly one authenticated MobileApi instance. */
export class ResourceCache {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(private readonly fetch: (path: string) => Promise<unknown>) {}

  snapshot(path: string | null): ResourceSnapshot {
    if (path === null) return empty;
    const entry = this.entries.get(path);
    if (!entry || !this.listeners.has(path) && this.expired(entry)) return empty;
    return entry.snapshot;
  }

  subscribe(path: string | null, listener: () => void) {
    if (path === null) return () => {};
    if (!this.listeners.has(path)) {
      const entry = this.entries.get(path);
      if (entry && this.expired(entry)) this.entries.delete(path);
      this.listeners.set(path, new Set());
    }
    const subscribers = this.listeners.get(path)!;
    subscribers.add(listener);
    return () => {
      subscribers.delete(listener);
      if (!subscribers.size) this.listeners.delete(path);
    };
  }

  private expired(entry: Entry) {
    return !entry.pending && Date.now() - entry.checkedAt > keepFor;
  }

  private notify(path: string) {
    this.listeners.get(path)?.forEach(listener => listener());
  }

  private store(path: string, entry: Entry) {
    this.entries.delete(path);
    this.entries.set(path, entry);
    if (this.entries.size > maxEntries) {
      const keys = [...this.entries.keys()];
      const oldest = keys.find(key => !this.listeners.has(key)) ?? keys[0];
      this.entries.delete(oldest);
      this.notify(oldest);
    }
  }

  prime(path: string, data: unknown) {
    if (this.entries.has(path)) return;
    this.store(path, { checkedAt: Date.now(), snapshot: { data } });
    this.notify(path);
  }

  read<T>(path: string, force = false): Promise<T> {
    const previous = this.entries.get(path);
    if (previous?.pending) return previous.pending as Promise<T>;
    if (!force && previous?.snapshot.data !== undefined && Date.now() - previous.checkedAt < freshFor) {
      this.store(path, previous);
      return Promise.resolve(previous.snapshot.data as T);
    }
    const snapshot = previous && (this.listeners.has(path) || !this.expired(previous)) ? previous.snapshot : empty;
    const entry: Entry = { snapshot: snapshot.data === undefined ? empty : snapshot, checkedAt: previous?.checkedAt ?? 0 };
    const pending = this.fetch(path).then(data => {
      if (this.entries.get(path) !== entry) throw new Error("This request is out of date. Try again.");
      entry.snapshot = { data };
      entry.checkedAt = Date.now();
      this.notify(path);
      return data as T;
    }).catch(error => {
      if (this.entries.get(path) === entry && entry.snapshot.data === undefined) {
        entry.snapshot = { error: error instanceof Error ? error.message : "Something went wrong. Try again." };
        entry.checkedAt = Date.now();
        this.notify(path);
      }
      throw error;
    }).finally(() => { entry.pending = undefined; });
    entry.pending = pending;
    this.store(path, entry);
    if (entry.snapshot !== previous?.snapshot) this.notify(path);
    return pending;
  }

  invalidate(matches: (path: string) => boolean, keepData: (path: string) => boolean, error?: string) {
    for (const [path, entry] of this.entries) {
      if (!matches(path)) continue;
      const snapshot = keepData(path) ? entry.snapshot : error ? { error } : empty;
      // Replace the entry so a request started before the write/denial cannot refill it.
      this.entries.set(path, { checkedAt: 0, snapshot });
      if (snapshot !== entry.snapshot) this.notify(path);
    }
  }

  updateData(transform: (path: string, data: unknown) => unknown) {
    for (const [path, entry] of this.entries) {
      const data = transform(path, entry.snapshot.data);
      if (data === entry.snapshot.data) continue;
      entry.snapshot = { ...entry.snapshot, data };
      this.notify(path);
    }
  }

  clear() {
    this.entries.clear();
    for (const path of this.listeners.keys()) this.notify(path);
  }
}
