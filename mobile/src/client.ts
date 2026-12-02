import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { ResourceCache } from "./resource-cache";
import type { Site } from "../shared/contracts";
import { canShowWorkValues, removeHiddenWorkValues } from "./work-value-access";

export const apiUrl = process.env.EXPO_PUBLIC_CONSTAT_API_URL?.trim().replace(/\/+$/, "");
export const startupSiteKey = "constat-field.startup-site";
const storageOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const local = {
  get: (key: string) => SecureStore.getItemAsync(key),
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value, storageOptions),
  remove: (key: string) => SecureStore.deleteItemAsync(key),
};

export class RequestError extends Error {
  constructor(readonly status: number, message: string, readonly field?: string, readonly code?: string) {
    super(message);
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}

type RequestOptions = { method?: "POST" | "PUT" | "DELETE"; body?: unknown; signal?: AbortSignal };

export class MobileApi {
  constructor(private token?: string, private expire?: (token: string) => void) {}
  readonly resources = new ResourceCache(path => this.request(path));
  private readonly workValueSites = new Set<string>();
  private readonly siteAccessVersions = new Map<string, string>();
  private readonly checkingSiteAccess = new Set<string>();
  private readonly siteAccessListeners = new Set<(siteId: string) => void>();

  subscribeSiteAccess(listener: (siteId: string) => void) {
    this.siteAccessListeners.add(listener);
    return () => { this.siteAccessListeners.delete(listener); };
  }

  private signalSiteAccessChange(siteId: string) {
    if (!this.siteAccessVersions.has(siteId) || this.checkingSiteAccess.has(siteId)) return;
    this.checkingSiteAccess.add(siteId);
    this.workValueSites.delete(siteId);
    const prefix = this.sitePath(siteId, "");
    this.resources.invalidate(key => key.startsWith(prefix), () => false);
    this.siteAccessListeners.forEach(listener => listener(siteId));
  }

  acceptSiteAccess(site: Site) {
    const previous = this.siteAccessVersions.get(site.id);
    if (previous !== undefined && previous !== site.accessVersion) {
      const prefix = this.sitePath(site.id, "");
      this.resources.invalidate(key => key.startsWith(prefix), () => false);
    }
    if (site.accessVersion) this.siteAccessVersions.set(site.id, site.accessVersion);
    this.checkingSiteAccess.delete(site.id);
    this.updateWorkValueAccess([site]);
  }

  updateWorkValueAccess(sites: readonly Site[]) {
    this.workValueSites.clear();
    for (const site of sites) {
      if (canShowWorkValues(site)) this.workValueSites.add(site.id);
    }
    this.resources.updateData((path, data) => removeHiddenWorkValues(path, data, this.workValueSites));
  }

  private clearDeniedReads(path: string, message: string) {
    const prefix = /^\/v1\/sites\/[^/]+\//.exec(path)?.[0];
    this.resources.invalidate(key => !prefix || key.startsWith(prefix), () => false, message);
  }

  invalidateAfterSave(path: string) {
    const match = /^(\/v1\/sites\/[^/]+\/)([^/?]+)/.exec(path);
    if (!match) return;
    const [, prefix, resource] = match;
    const diary = resource === "records" && /[?&]metric=daily-work-notes(?:&|$)/.test(path);
    const matches = (key: string) => key.startsWith(prefix) && (
      key.startsWith(prefix + "on-site?") || key.startsWith(prefix + resource + "?") || key.startsWith(prefix + resource + "/") ||
      (resource === "records" && key.startsWith(prefix + "attendance?")) ||
      (resource === "attendance" && key.startsWith(prefix + "records?") && /[?&]metric=attendance(?:&|$)/.test(key)) ||
      (diary && key.startsWith(prefix + "journal"))
    );
    this.resources.invalidate(matches, key => !key.includes("/entry?") && !key.includes("/previous-closing?"));
  }

  private sessionDigest?: Promise<string>;

  private identity() {
    if (this.token) return this.sessionDigest ??= digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([apiUrl, this.token]));
  }

  private async draftAccountKey() {
    const hash = await this.identity();
    return hash ? "constat-field.draft-account." + hash : undefined;
  }

  async startupSite(saved: string | null) {
    const hash = await this.identity();
    if (saved && hash) {
      try {
        const hint: unknown = JSON.parse(saved);
        if (Array.isArray(hint) && hint[0] === hash && (hint[1] === null || typeof hint[1] === "string")) {
          return hint[1] as string | null;
        }
      } catch { /* Treat unreadable preferences as a missing hint. */ }
    }
    const account = await this.draftAccount();
    return account ? local.get("constat-field.site." + account) : null;
  }

  private siteWrite = Promise.resolve();

  rememberStartupSite(account: string, site: string | null) {
    const saved = this.siteWrite.then(async () => {
      const hash = await this.identity();
      if (!hash) return;
      await Promise.all([
        local.set(startupSiteKey, JSON.stringify([hash, site])),
        site ? local.set("constat-field.site." + account, site) : undefined,
      ]);
    });
    this.siteWrite = saved.catch(() => {});
    return saved;
  }

  private draftAccountWrite?: Promise<void>;

  rememberDraftAccount(account: string) {
    return this.draftAccountWrite ??= (async () => {
      const key = await this.draftAccountKey();
      if (!key) throw new Error("Sign in before protecting a draft.");
      await local.set(key, account);
    })().catch(error => { this.draftAccountWrite = undefined; throw error; });
  }

  async draftAccount() {
    const key = await this.draftAccountKey();
    return key ? local.get(key) : null;
  }

  async forgetDraftAccount() {
    const key = await this.draftAccountKey();
    await this.draftAccountWrite?.catch(() => {});
    await this.siteWrite;
    await local.remove(startupSiteKey).catch(() => {});
    if (key) await local.remove(key);
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    if (!apiUrl || !(/^https:\/\//i.test(apiUrl) || __DEV__ && /^http:\/\//i.test(apiUrl))) {
      throw new Error("Set the ConStat QA API address before opening the app.");
    }
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 25000);
    if (options.signal?.aborted) cancel();
    else options.signal?.addEventListener("abort", cancel, { once: true });
    const siteRequest = /^\/v1\/sites\/([^/]+)\/(?!access$)/.exec(path);
    const siteId = siteRequest?.[1];
    const versionAtStart = siteId && this.siteAccessVersions.get(siteId);
    try {
      const response = await fetch(apiUrl + path, {
        method: options.method ?? "GET",
        signal: controller.signal,
        headers: {
          ...(this.token ? { Authorization: "Bearer " + this.token } : {}),
          ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
      if (response.status === 204) return undefined as T;
      const result = await response.json();
      if (!response.ok) {
        const message = typeof result?.error === "string" ? result.error : "Try again.";
        if (response.status === 401 && this.token) {
          this.workValueSites.clear();
          this.siteAccessVersions.clear();
          this.checkingSiteAccess.clear();
          this.resources.clear();
          this.expire?.(this.token);
        }
        if (response.status === 403) {
          this.clearDeniedReads(path, message);
          if (siteId && result?.code === "site_unavailable") this.signalSiteAccessChange(siteId);
        }
        if (!options.method && [400, 404, 410].includes(response.status)) {
          this.resources.invalidate(key => key === path, () => false, message);
        }
        throw new RequestError(response.status, message, typeof result?.field === "string" ? result.field : undefined,
          typeof result?.code === "string" ? result.code : undefined);
      }
      const version = response.headers.get("x-constat-site-access");
      if (siteId && versionAtStart) {
        const currentVersion = this.siteAccessVersions.get(siteId);
        if (version && version !== versionAtStart && versionAtStart === currentVersion) this.signalSiteAccessChange(siteId);
        if (!options.method && (this.checkingSiteAccess.has(siteId) || currentVersion !== versionAtStart)) {
          throw new RequestError(409, "Site access changed. Loading the latest permissions.");
        }
      }
      if (options.method === "PUT") this.invalidateAfterSave(path);
      return removeHiddenWorkValues(path, result, this.workValueSites) as T;
    } catch (error) {
      if (error instanceof RequestError) throw error;
      throw new Error("Couldn’t connect to ConStat. Check your connection and retry.");
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", cancel);
    }
  }

  sitePath(siteId: string, resource: string, date?: string) {
    return "/v1/sites/" + encodeURIComponent(siteId) + "/" + resource +
      (date ? "?date=" + encodeURIComponent(date) : "");
  }

  references(siteId: string, metricId: string) {
    return this.sitePath(siteId, "references") + "?metric=" + encodeURIComponent(metricId);
  }
}

export function useResource<T>(api: MobileApi, path: string | null, refresh = 0, {
  fresh = false, enabled = true, onError,
}: { fresh?: boolean; enabled?: boolean; onError?: (error: unknown) => void } = {}) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  const [pull, setPull] = useState<{ api: MobileApi; path: string }>();
  const pendingPull = useRef<typeof pull>(undefined);
  const reload = useCallback(() => {
    if (!enabled || !path || fresh || pendingPull.current?.api === api && pendingPull.current.path === path) return;
    const read = { api, path };
    pendingPull.current = read;
    setPull(read);
    void api.resources.read<T>(path, true).catch(error => {
      if (pendingPull.current === read) onError?.(error);
    }).finally(() => {
      if (pendingPull.current === read) pendingPull.current = undefined;
      setPull(current => current === read ? undefined : current);
    });
  }, [api, enabled, fresh, onError, path]);
  useEffect(() => () => { pendingPull.current = undefined; }, [api, enabled, path]);
  const previousRead = useRef({ refresh, attempt });
  const [verified, setVerified] = useState<{ api: MobileApi; path: string; attempt: number; refresh: number; data?: T; error?: string }>();
  const subscribe = useCallback((listener: () => void) => api.resources.subscribe(path, listener), [api, path]);
  const snapshot = useCallback(() => api.resources.snapshot(path), [api, path]);
  const cached = useSyncExternalStore(subscribe, snapshot);
  const previous = verified?.api === api && verified.path === path && verified.attempt === attempt &&
    verified.refresh === refresh ? verified : undefined;
  useEffect(() => {
    if (!path || !enabled) return;
    let mounted = true;
    const scope = { api, path, attempt, refresh };
    const forced = fresh || refresh !== previousRead.current.refresh || attempt !== previousRead.current.attempt;
    previousRead.current = { refresh, attempt };
    void api.resources.read<T>(path, forced).then(data => {
      if (mounted && fresh) setVerified({ ...scope, data });
    }).catch(error => {
      if (!mounted) return;
      if (fresh) setVerified({ ...scope, error: errorMessage(error) });
      onError?.(error);
    });
    return () => { mounted = false; };
  }, [api, path, attempt, refresh, fresh, enabled, onError]);
  const value = fresh ? previous : cached;
  const data = value?.data as T | undefined;
  const error = value?.error;
  return { data, error, loading: enabled && path !== null && data === undefined && !error, retry,
    refreshing: enabled && pull?.api === api && pull.path === path, reload };
}
