import { randomBytes } from "node:crypto";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { createClient, isAuthRefreshDiscardedError } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { dailyActivity } from "./activity";
import { attendanceDay, saveAttendance } from "./attendance";
import { ApiError } from "./errors";
import { machineryDay, machineryForm, machineryValidationError, previousClosing, saveMachinery } from "./machinery";
import { recordingError, recordingForm, recordingMedia, recordsDay, saveRecording } from "./recording";
import { maxEntryBody } from "./recording-media";
import { referenceRegister, references } from "./references";
import { sessionKey, type MobileSessions } from "./sessions";
import { metricGroups, requireDay, requireSite, workspace, type Client } from "./workspace";

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(1024),
}).strict();

function json(response: ServerResponse, status: number, body?: unknown) {
  response.writeHead(status, { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff" });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

async function readJson(request: IncomingMessage, limit = 512 * 1024) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new ApiError(415, "Send JSON to this endpoint.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) {
      request.resume();
      throw new ApiError(413, "This request exceeds the mobile size limit.");
    }
    chunks.push(buffer);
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

export function createMobileApi(config: {
  supabaseUrl: string; publishableKey: string; sessions: MobileSessions;
}): RequestListener {
  if (!isPublishableKey(config.publishableKey)) throw new Error("The mobile API needs a Supabase publishable or legacy anon key.");
  const { sessions } = config;
  const signedOut = () => new ApiError(401, "Sign in to continue.");
  // Reuse the SDK client for concurrent requests so it can share a refresh.
  // The encrypted store is the source of truth, including after API restart.
  const clients = new Map<string, Client>();

  function sessionClient(key: string) {
    const existing = clients.get(key);
    if (existing) return existing;
    const client = createClient<Database>(config.supabaseUrl, config.publishableKey, {
      auth: {
        storageKey: key, storage: sessions.storage(key),
        persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      },
    });
    clients.set(key, client);
    return client;
  }

  function removeSession(key: string) {
    clients.delete(key);
    sessions.remove(key);
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://localhost");
    const path = url.pathname;
    const method = request.method;
    if (method === "GET" && path === "/health") return json(response, 200, { status: "ok" });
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
      if (!sessions.add(sessionKey(config.supabaseUrl, token), JSON.stringify(data.session))) {
        await client.auth.signOut({ scope: "local" }).catch(() => {});
        throw new ApiError(503, "Too many mobile sessions. Try again later.");
      }
      for (const key of clients.keys()) if (!sessions.has(key)) clients.delete(key);
      return json(response, 201, { token });
    }

    // No forwarding to other ConStat routes. Mobile sessions only authorize this API.
    const siteRoute = /^\/v1\/sites\/([^/]+)\/(metrics|on-site|attendance|references|reference-register|machinery-usage|diesel|records)(?:\/(entry|previous-closing|media))?$/.exec(path);
    const action = siteRoute?.[2];
    const child = siteRoute?.[3];
    const machineryMetric = action === "machinery-usage" ? "daily-machinery-usage" : action === "diesel" ? "diesel" : null;
    const isSignOut = method === "DELETE" && path === "/v1/session";
    const isWorkspace = method === "GET" && path === "/v1/workspace";
    const isSiteRequest = siteRoute && (child === "entry" ? (machineryMetric || action === "records") && (method === "GET" || method === "PUT")
      : child === "previous-closing" ? action === "machinery-usage" && method === "GET"
        : child === "media" ? action === "records" && method === "GET"
        : method === "GET" || method === "PUT" && action === "attendance");
    if (!isSignOut && !isWorkspace && !isSiteRequest) throw new ApiError(404, "This mobile action is unavailable.");

    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? "")?.[1];
    const key = token ? sessionKey(config.supabaseUrl, token) : "";
    if (!sessions.has(key)) {
      clients.delete(key);
      throw signedOut();
    }

    const client = sessionClient(key);
    if (isSignOut) {
      try {
        await client.auth.signOut({ scope: "local" });
      } finally {
        removeSession(key);
      }
      return json(response, 204);
    }
    let identity = await client.auth.getUser();
    // An overlapping process may have persisted the refreshed token first.
    if (isAuthRefreshDiscardedError(identity.error) && sessions.has(key)) {
      identity = await client.auth.getUser();
    }
    if (!sessions.has(key)) {
      clients.delete(key);
      throw signedOut();
    }
    if (identity.error) {
      const { status, name } = identity.error;
      if (!isAuthRefreshDiscardedError(identity.error) &&
          ((status && status < 500 && status !== 429) || name === "AuthSessionMissingError")) {
        removeSession(key);
        throw signedOut();
      }
      throw new ApiError(503, "Could not check your session. Try again.");
    }
    if (!identity.data.user) {
      removeSession(key);
      throw signedOut();
    }
    const user = identity.data.user;
    if (isWorkspace) return json(response, 200, await workspace(client, user));
    const [, siteId] = siteRoute!;
    const context = await requireSite(client, user, siteId);
    if (action === "metrics") return json(response, 200, await metricGroups(client, context));
    if (action === "references") return json(response, 200, await references(client, context, url.searchParams.get("metric")));
    if (action === "reference-register") return json(response, 200, await referenceRegister(client, context, url.searchParams.get("metric")));
    const date = requireDay(context, url.searchParams.get("date"));
    if (action === "on-site") return json(response, 200, await dailyActivity(client, user.id, context, date));
    if (action === "records") {
      const metric = url.searchParams.get("metric");
      const recordId = url.searchParams.get("id");
      if (child === "media") return json(response, 200, await recordingMedia(
        client, context, metric, date, recordId, url.searchParams.get("attachment"),
      ));
      if (child !== "entry") return json(response, 200, await recordsDay(client, context, metric, date));
      if (method === "GET") return json(response, 200, await recordingForm(client, context, metric, date, recordId));
      const body = await readJson(request, metric === "accounts" || metric === "daily-work-notes" ? maxEntryBody : undefined);
      const saved = await saveRecording(client, context, metric, date, user.id, body).catch(error => {
        throw recordingError(error);
      });
      return json(response, 200, saved);
    }
    if (machineryMetric) {
      if (child === "previous-closing") return json(response, 200, await previousClosing(
        client, context, date, url.searchParams.get("machine"), url.searchParams.get("unit"),
      ));
      if (child !== "entry") return json(response, 200, await machineryDay(client, context, machineryMetric, date));
      if (method === "GET") return json(response, 200, await machineryForm(client, context, machineryMetric, date, url.searchParams.get("id")));
      const saved = await saveMachinery(client, context, machineryMetric, date, await readJson(request)).catch(error => {
        throw machineryValidationError(error);
      });
      return json(response, 200, saved);
    }
    const day = method === "PUT"
      ? await saveAttendance(client, context, date, await readJson(request))
      : await attendanceDay(client, context, date);
    return json(response, 200, day);
  }

  return (request, response) => {
    void handle(request, response).catch(error => {
      if (error instanceof ApiError) {
        json(response, error.status, { error: error.message, field: error.fieldId });
      } else {
        // Keep credentials, record bodies and raw database errors off the wire and out of logs.
        console.error("Mobile request failed:", request.method, error instanceof Error ? error.name : "Data API error");
        json(response, 503, { error: "Could not load or save site data. Try again." });
      }
    });
  };
}
