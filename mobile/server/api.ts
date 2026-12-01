import { kolkataDay } from "@/lib/dashboard-date-range";
import { randomBytes } from "node:crypto";
import { createClient, isAuthRefreshDiscardedError, type AuthError, type User } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { dailyActivity } from "./activity";
import { siteJournal } from "./journal";
import { historyRequest } from "./history";
import { attendanceDay, saveAttendance } from "./attendance";
import { ApiError } from "./errors";
import { dieselMedia, machineryDay, machineryForm, machineryHistory, machineryValidationError, previousClosing, saveMachinery } from "./machinery";
import { recordingError, recordingForm, recordingMedia, recordsDay, recordsHistory, saveRecording } from "./recording";
import { maxEntryBody } from "./recording-media";
import { referenceRegister, references } from "./references";
import { sessionKey, type SessionAccess, type SessionStore } from "./session-state";
import { StartupAuthDiagnostics } from "./startup-auth";
import { RequestTimings } from "./timings";
import { metricGroups, requireDay, requireSite, startup, workspace } from "./workspace";

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(1024),
}).strict();

function json(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: {
    "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  } });
}

async function readJson(request: Request, limit = 512 * 1024) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    throw new ApiError(415, "Send JSON to this endpoint.");
  }
  const tooLarge = () => new ApiError(413, "This request exceeds the mobile size limit.");
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge();
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > limit) throw tooLarge();
        chunks.push(chunk.value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new ApiError(400, "Review the request and try again.");
  }
}

export function isPublishableKey(key: string) {
  if (key.startsWith("sb_publishable_")) return true;
  try {
    return JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8")).role === "anon";
  } catch {
    return false;
  }
}

export type MobileApiConfig = {
  supabaseUrl: string; publishableKey: string; sessions: SessionStore;
};

export function createMobileHandler(config: MobileApiConfig, pathPrefix = "") {
  if (!isPublishableKey(config.publishableKey)) throw new Error("The mobile API needs a Supabase publishable or legacy anon key.");
  const { sessions, supabaseUrl, publishableKey } = config;
  const signedOut = () => new ApiError(401, "Sign in to continue.");
  type Authorization = { user: User; accessToken: string } | { signedOut: true } | { error: ApiError };

  const unavailable = () => new ApiError(503, "Could not check your session. Try again.");
  const terminal = (error: AuthError) => !isAuthRefreshDiscardedError(error) &&
    ((!!error.status && error.status < 500 && error.status !== 429) || error.name === "AuthSessionMissingError");

  function storedToken(state: string | null) {
    return state ? JSON.parse(state) as { access_token?: string; expires_at?: number } : null;
  }

  function locked<T>(key: string, timings: RequestTimings | undefined, work: (access: SessionAccess) => Promise<T>) {
    const start = performance.now();
    return sessions.withSession(key, access => {
      timings?.elapsed("session-lock", start);
      return work(access);
    });
  }

  async function authorize(key: string, isSignOut: boolean, { timings, diagnostics, global }: {
    timings?: RequestTimings; diagnostics?: StartupAuthDiagnostics; global?: { fetch: typeof fetch };
  }): Promise<Authorization> {
    const authOptions = { autoRefreshToken: false, detectSessionInUrl: false };
    if (isSignOut) {
      let state = await locked(key, timings, async access => {
        const authState = await access.storage(key).getItem(key);
        if (authState) await access.remove(key);
        return authState;
      });
      if (!state) return { error: signedOut() };
      // Revoke the mobile token before contacting Supabase. The detached state
      // lets its SDK sign out the same session even if it must rotate its JWT.
      const client = createClient<Database>(supabaseUrl, publishableKey, {
        global,
        auth: { ...authOptions, storageKey: key, persistSession: true, storage: {
          getItem: name => name === key ? state : null,
          setItem: (name, value) => { if (name === key) state = value; },
          removeItem: name => { if (name === key) state = null; },
        } },
      });
      await client.auth.signOut({ scope: "local" }).catch(() => {});
      return { signedOut: true };
    }

    const reload = () => locked<{ accessToken: string } | { error: ApiError }>(key, timings, async access => {
      if (!await access.has(key)) return { error: signedOut() };
      const client = createClient<Database>(supabaseUrl, publishableKey, {
        global,
        auth: { ...authOptions, storageKey: key, storage: access.storage(key), persistSession: true },
      });
      // The SDK reads the latest state after acquiring the lock. Only a refresh
      // can rotate the credentials, and its storage adapter commits them here.
      const session = await client.auth.getSession();
      if (session.error) diagnostics?.recordError("refresh", session.error);
      if (session.error && !terminal(session.error)) return { error: unavailable() };
      if (session.error || !session.data.session || !await access.has(key)) {
        await access.remove(key);
        return { error: signedOut() };
      }
      return { accessToken: session.data.session.access_token };
    });

    const verifier = createClient<Database>(supabaseUrl, publishableKey, {
      global, auth: { ...authOptions, persistSession: false },
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      const lookup = performance.now();
      const state = storedToken(await sessions.read(key));
      timings?.elapsed("session-read", lookup);
      if (!state) return { error: signedOut() };
      const fresh = state.access_token && (state.expires_at ?? 0) * 1000 - Date.now() > 90_000;
      const current = fresh ? { accessToken: state.access_token! } : await reload();
      if (!("accessToken" in current)) return current;

      // Verify every request with Supabase, outside the row lock. A session
      // removed during the Auth call must not authorize this request.
      const { accessToken } = current;
      const identity = await verifier.auth.getUser(accessToken);
      if (identity.error) diagnostics?.recordError("auth", identity.error);
      const recheck = performance.now();
      const active = await sessions.has(key);
      timings?.elapsed("session-read", recheck);
      if (!active) return { error: signedOut() };
      if (identity.error && !terminal(identity.error)) return { error: unavailable() };
      if (identity.error || !identity.data.user) {
        const removed = await locked<boolean>(key, timings, async access => {
          const latest = storedToken(await access.storage(key).getItem(key));
          if (latest && latest.access_token !== accessToken) return false;
          await access.remove(key);
          return true;
        });
        if (removed) return { error: signedOut() };
        continue;
      }
      return { user: identity.data.user, accessToken };
    }
    return { error: unavailable() };
  }

  async function handle(request: Request, url: URL, timings?: RequestTimings, diagnostics?: StartupAuthDiagnostics) {
    const path = pathPrefix && !url.pathname.startsWith(pathPrefix + "/") ? "" : url.pathname.slice(pathPrefix.length);
    const method = request.method;
    if (method === "GET" && path === "/health") return json(200, { status: "ok" });
    if (method === "POST" && path === "/v1/session") {
      const input = loginSchema.safeParse(await readJson(request));
      if (!input.success) throw new ApiError(400, "Enter your ConStat email address and password.");
      const client = createClient<Database>(config.supabaseUrl, config.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data, error } = await client.auth.signInWithPassword({
        email: input.data.email.trim().toLowerCase(), password: input.data.password,
      });
      if (error) {
        if (error.status === 429) throw new ApiError(429, "Too many sign-in attempts. Try again later.");
        if (!error.status || error.status >= 500) throw new ApiError(503, "Sign-in is temporarily unavailable. Try again.");
      }
      if (!data.session) throw new ApiError(401, "Check your email and password, then try again.");
      const token = randomBytes(32).toString("base64url");
      if (!await sessions.add(sessionKey(supabaseUrl, token), JSON.stringify(data.session))) {
        await client.auth.signOut({ scope: "local" }).catch(() => {});
        throw new ApiError(503, "Too many mobile sessions. Try again later.");
      }
      return json(201, { token });
    }

    // No forwarding to other ConStat routes. Mobile sessions only authorize this API.
    const siteRoute = /^\/v1\/sites\/([^/]+)\/(access|metrics|on-site|attendance|references|reference-register|machinery-usage|diesel|records|journal|quick-record)(?:\/(entry|previous-closing|media))?$/.exec(path);
    const action = siteRoute?.[2];
    const child = siteRoute?.[3];
    const machineryMetric = action === "machinery-usage" ? "daily-machinery-usage" : action === "diesel" ? "diesel" : null;
    const isSignOut = method === "DELETE" && path === "/v1/session";
    const isWorkspace = method === "GET" && path === "/v1/workspace";
    const isStartup = method === "GET" && path === "/v1/startup";
    const isSiteRequest = siteRoute && (child === "entry" ? (machineryMetric || action === "records") && (method === "GET" || method === "PUT")
      : child === "previous-closing" ? action === "machinery-usage" && method === "GET"
        : child === "media" ? (action === "records" || action === "diesel") && method === "GET"
        : method === "GET" || method === "PUT" && action === "attendance");
    if (!isSignOut && !isWorkspace && !isStartup && !isSiteRequest) throw new ApiError(404, "This mobile action is unavailable.");

    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) throw signedOut();
    const authStarted = performance.now();
    const upstream = diagnostics?.observe(timings?.fetch ?? fetch) ?? timings?.fetch;
    const global = upstream && { fetch: upstream };
    const authorization = await authorize(sessionKey(supabaseUrl, token), isSignOut, { timings, diagnostics, global });
    timings?.elapsed("authorization", authStarted);
    if ("error" in authorization) throw authorization.error;
    if ("signedOut" in authorization) return json(204);
    const { user, accessToken } = authorization;
    const client = createClient<Database>(supabaseUrl, publishableKey, {
      accessToken: async () => accessToken, global,
    });
    if (isStartup) return json(200, await startup(client, user, url.searchParams.get("site"),
      (context, day) => dailyActivity(client, context, requireDay(context, day)), diagnostics));
    if (isWorkspace) {
      const siteId = url.searchParams.get("initialSite");
      return json(200, await workspace(client, user, siteId ? {
        siteId, load: (context, day) => dailyActivity(client, context, requireDay(context, day)),
      } : undefined));
    }
    const [, siteId] = siteRoute!;
    const accessStarted = performance.now();
    const history = method === "GET" && !child && url.searchParams.get("view") === "history" &&
      (action === "attendance" || action === "records" || !!machineryMetric);
    const includeTracking = history || method === "GET" && (action === "on-site" || action === "metrics" ||
      action === "journal" || action === "quick-record" || action === "references" || action === "reference-register" ||
      action === "records" && child !== "media");
    const context = await requireSite(client, user, siteId, includeTracking);
    timings?.elapsed("site-access", accessStarted);
    const siteJson = (status: number, body: unknown) => {
      const response = json(status, body);
      if (context.site.accessVersion) response.headers.set("X-Constat-Site-Access", context.site.accessVersion);
      return response;
    };
    if (action === "access") return siteJson(200, { site: context.site, today: kolkataDay() });
    if (action === "metrics") return siteJson(200, await metricGroups(client, context));
    if (action === "references") return siteJson(200, await references(client, context, url.searchParams.get("metric")));
    if (action === "reference-register") return siteJson(200, await referenceRegister(client, context, url.searchParams.get("metric")));
    if (action === "journal") return siteJson(200, await siteJournal(client, context, url.searchParams.get("before")));
    if (history) {
      const query = historyRequest(context, url.searchParams);
      return siteJson(200, machineryMetric ? await machineryHistory(client, context, machineryMetric, query)
        : await recordsHistory(client, context, action === "attendance" ? "attendance" : url.searchParams.get("metric"),
          query, url.searchParams.get("item")));
    }
    const date = requireDay(context, url.searchParams.get("date"));
    if (action === "on-site") return siteJson(200, await dailyActivity(client, context, date));
    if (action === "quick-record") return siteJson(200, {
      actions: context.site.readOnly || context.editIds?.length === 0 ? [] : (await dailyActivity(client, context, date)).quickActions ?? [],
      materials: [],
    });
    if (action === "records") {
      const metric = url.searchParams.get("metric");
      const recordId = url.searchParams.get("id");
      if (child === "media") return siteJson(200, await recordingMedia(
        client, context, metric, date, recordId, url.searchParams.get("attachment"),
      ));
      if (child !== "entry") return siteJson(200, await recordsDay(client, context, metric, date));
      if (method === "GET") return siteJson(200, await recordingForm(client, context, metric, date, recordId,
        url.searchParams.get("quantitiesOnly") !== "1"));
      const body = await readJson(request, metric === "accounts" || metric === "daily-work-notes" ? maxEntryBody : undefined);
      const saved = await saveRecording(client, context, metric, date, user.id, body).catch(error => {
        throw recordingError(error);
      });
      return siteJson(200, saved);
    }
    if (machineryMetric) {
      if (child === "media") return siteJson(200, await dieselMedia(client, context, date, url.searchParams.get("id"), url.searchParams.get("attachment")));
      if (child === "previous-closing") return siteJson(200, await previousClosing(
        client, context, date, url.searchParams.get("machine"), url.searchParams.get("unit"),
      ));
      if (child !== "entry") return siteJson(200, await machineryDay(client, context, machineryMetric, date));
      if (method === "GET") return siteJson(200, await machineryForm(client, context, machineryMetric, date, url.searchParams.get("id")));
      const saved = await saveMachinery(client, context, machineryMetric, date, await readJson(request, machineryMetric === "diesel" ? maxEntryBody : undefined), user.id).catch(error => {
        throw machineryValidationError(error);
      });
      return siteJson(200, saved);
    }
    const day = method === "PUT"
      ? await saveAttendance(client, context, date, await readJson(request))
      : await attendanceDay(client, context, date, url.searchParams.get("submissionId"));
    return siteJson(200, day);
  }

  return async (request: Request) => {
    let diagnostics: StartupAuthDiagnostics | undefined;
    try {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === pathPrefix + "/v1/startup") {
        diagnostics = new StartupAuthDiagnostics(supabaseUrl.replace(/\/$/, ""));
      }
      const timings = request.headers.get("x-constat-timing") === "1" && request.headers.has("authorization")
        ? new RequestTimings() : undefined;
      const response = await handle(request, url, timings, diagnostics);
      if (timings && response.ok) response.headers.set("Server-Timing", timings.header());
      return response;
    } catch (error) {
      const response = error instanceof ApiError
        ? json(error.status, { error: error.message, field: error.fieldId, code: error.code })
        : json(503, { error: "Could not load or save site data. Try again." });
      const reported = diagnostics?.report(response);
      // Keep credentials, request bodies and raw database errors out of logs.
      if (!reported && !(error instanceof ApiError)) {
        try { console.error("Mobile request failed:", request.method, error instanceof Error ? "Error" : "Data API error"); }
        catch { /* Logging must not prevent returning the error response. */ }
      }
      return response;
    }
  };
}
