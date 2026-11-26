import { randomBytes } from "node:crypto";
import { createClient, isAuthRefreshDiscardedError, type User } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { dailyActivity } from "./activity";
import { attendanceDay, saveAttendance } from "./attendance";
import { ApiError } from "./errors";
import { machineryDay, machineryForm, machineryValidationError, previousClosing, saveMachinery } from "./machinery";
import { recordingError, recordingForm, recordingMedia, recordsDay, saveRecording } from "./recording";
import { maxEntryBody } from "./recording-media";
import { referenceRegister, references } from "./references";
import { sessionKey, type SessionStore } from "./session-state";
import { metricGroups, requireDay, requireSite, workspace, type Client } from "./workspace";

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

  async function authorize(key: string, isSignOut: boolean): Promise<Authorization> {
    // Release the lock after authentication. Business requests use the verified user JWT
    // and remain subject to the same site checks and row-level security.
    return sessions.withSession(key, async access => {
      if (!await access.has(key)) return { error: signedOut() };
      const client = createClient<Database>(supabaseUrl, publishableKey, {
        auth: {
          storageKey: key, storage: access.storage(key), persistSession: true,
          autoRefreshToken: false, detectSessionInUrl: false,
        },
      });
      if (isSignOut) {
        await client.auth.signOut({ scope: "local" }).catch(() => {});
        await access.remove(key);
        return { signedOut: true };
      }
      let identity = await client.auth.getUser();
      if (isAuthRefreshDiscardedError(identity.error) && await access.has(key)) identity = await client.auth.getUser();
      if (!await access.has(key)) return { error: signedOut() };
      if (identity.error) {
        const { status, name } = identity.error;
        if (!isAuthRefreshDiscardedError(identity.error) &&
            ((status && status < 500 && status !== 429) || name === "AuthSessionMissingError")) {
          await access.remove(key);
          return { error: signedOut() };
        }
        return { error: new ApiError(503, "Could not check your session. Try again.") };
      }
      const session = await client.auth.getSession();
      if (session.error) return { error: new ApiError(503, "Could not check your session. Try again.") };
      if (!identity.data.user || !session.data.session) {
        await access.remove(key);
        return { error: signedOut() };
      }
      return { user: identity.data.user, accessToken: session.data.session.access_token };
    });
  }

  async function handle(request: Request) {
    const url = new URL(request.url);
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

    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) throw signedOut();
    const authorization = await authorize(sessionKey(supabaseUrl, token), isSignOut);
    if ("error" in authorization) throw authorization.error;
    if ("signedOut" in authorization) return json(204);
    const { user, accessToken } = authorization;
    const client = createClient<Database>(supabaseUrl, publishableKey, { accessToken: async () => accessToken });
    if (isWorkspace) return json(200, await workspace(client, user));
    const [, siteId] = siteRoute!;
    const context = await requireSite(client, user, siteId);
    if (action === "metrics") return json(200, await metricGroups(client, context));
    if (action === "references") return json(200, await references(client, context, url.searchParams.get("metric")));
    if (action === "reference-register") return json(200, await referenceRegister(client, context, url.searchParams.get("metric")));
    const date = requireDay(context, url.searchParams.get("date"));
    if (action === "on-site") return json(200, await dailyActivity(client, user.id, context, date));
    if (action === "records") {
      const metric = url.searchParams.get("metric");
      const recordId = url.searchParams.get("id");
      if (child === "media") return json(200, await recordingMedia(
        client, context, metric, date, recordId, url.searchParams.get("attachment"),
      ));
      if (child !== "entry") return json(200, await recordsDay(client, context, metric, date));
      if (method === "GET") return json(200, await recordingForm(client, context, metric, date, recordId));
      const body = await readJson(request, metric === "accounts" || metric === "daily-work-notes" ? maxEntryBody : undefined);
      const saved = await saveRecording(client, context, metric, date, user.id, body).catch(error => {
        throw recordingError(error);
      });
      return json(200, saved);
    }
    if (machineryMetric) {
      if (child === "previous-closing") return json(200, await previousClosing(
        client, context, date, url.searchParams.get("machine"), url.searchParams.get("unit"),
      ));
      if (child !== "entry") return json(200, await machineryDay(client, context, machineryMetric, date));
      if (method === "GET") return json(200, await machineryForm(client, context, machineryMetric, date, url.searchParams.get("id")));
      const saved = await saveMachinery(client, context, machineryMetric, date, await readJson(request)).catch(error => {
        throw machineryValidationError(error);
      });
      return json(200, saved);
    }
    const day = method === "PUT"
      ? await saveAttendance(client, context, date, await readJson(request))
      : await attendanceDay(client, context, date, url.searchParams.get("submissionId"));
    return json(200, day);
  }

  return async (request: Request) => {
    try {
      return await handle(request);
    } catch (error) {
      if (error instanceof ApiError) return json(error.status, { error: error.message, field: error.fieldId });
      // Keep credentials, request bodies and raw database errors out of logs.
      console.error("Mobile request failed:", request.method, error instanceof Error ? error.name : "Data API error");
      return json(503, { error: "Could not load or save site data. Try again." });
    }
  };
}
