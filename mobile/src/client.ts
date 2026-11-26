import { useEffect, useState } from "react";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";

export const apiUrl = process.env.EXPO_PUBLIC_CONSTAT_API_URL?.trim().replace(/\/+$/, "");
const storageOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const local = {
  get: (key: string) => SecureStore.getItemAsync(key),
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value, storageOptions),
  remove: (key: string) => SecureStore.deleteItemAsync(key),
};

export class RequestError extends Error {
  constructor(readonly status: number, message: string, readonly field?: string) {
    super(message);
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}

type RequestOptions = { method?: "POST" | "PUT" | "DELETE"; body?: unknown; signal?: AbortSignal };

export class MobileApi {
  constructor(private token?: string, private expire?: (token: string) => void) {}

  private draftAccountKey() {
    return this.token ? digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([apiUrl, this.token]))
      .then(hash => "constat-field.draft-account." + hash) : undefined;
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
        if (response.status === 401 && this.token) this.expire?.(this.token);
        throw new RequestError(response.status, typeof result?.error === "string" ? result.error : "Try again.",
          typeof result?.field === "string" ? result.field : undefined);
      }
      return result as T;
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

export function useResource<T>(api: MobileApi, path: string | null, refresh = 0) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ api: MobileApi; path: string; attempt: number; refresh: number; data?: T; error?: string }>();
  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    const scope = { api, path, attempt, refresh };
    void api.request<T>(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ ...scope, data });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ ...scope, error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [api, path, attempt, refresh]);
  const current = result?.api === api && result.path === path && result.attempt === attempt ? result : undefined;
  const error = current?.refresh === refresh ? current.error : undefined;
  return { data: current?.data, error, loading: path !== null && current?.data === undefined && !error,
    retry: () => setAttempt(value => value + 1) };
}
