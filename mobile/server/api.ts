import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { dailyActivity } from "./activity";
import { attendanceDay, saveAttendance } from "./attendance";
import { ApiError } from "./errors";
import { references } from "./references";
import { metricGroups, requireDay, requireSite, workspace, type Client } from "./workspace";

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(1024),
}).strict();
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const sessionLimit = 250;

function json(response: ServerResponse, status: number, body?: unknown) {
  response.writeHead(status, { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff" });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

async function readJson(request: IncomingMessage) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new ApiError(415, "Send JSON to this endpoint.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 512 * 1024) {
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

function tokenKey(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function isPublishableKey(key: string) {
  if (key.startsWith("sb_publishable_")) return true;
  try {
    return JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8")).role === "anon";
  } catch {
    return false;
  }
}

export function createMobileApi(config: { supabaseUrl: string; publishableKey: string }): RequestListener {
  if (!isPublishableKey(config.publishableKey)) throw new Error("The mobile API needs a Supabase publishable or legacy anon key.");
  const sessions = new Map<string, { client: Client; expiresAt: number }>();
  const signedOut = () => new ApiError(401, "Sign in to continue.");

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://localhost");
    const path = url.pathname;
    const method = request.method;
    if (method === "GET" && path === "/health") return json(response, 200, { status: "ok" });
    if (method === "POST" && path === "/v1/session") {
      const input = loginSchema.safeParse(await readJson(request));
      if (!input.success) throw new ApiError(400, "Enter your ConStat email address and password.");
      const now = Date.now();
      for (const [key, session] of sessions) if (session.expiresAt <= now) sessions.delete(key);
      if (sessions.size >= sessionLimit) throw new ApiError(503, "Too many mobile sessions. Try again later.");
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
      sessions.set(tokenKey(token), { client, expiresAt: now + sessionLifetime });
      return json(response, 201, { token });
    }

    // No forwarding to other ConStat routes. Mobile sessions only authorize this API.
    const siteRoute = /^\/v1\/sites\/([^/]+)\/(metrics|on-site|attendance|references)$/.exec(path);
    const isSignOut = method === "DELETE" && path === "/v1/session";
    const isWorkspace = method === "GET" && path === "/v1/workspace";
    const isSiteRequest = siteRoute && (method === "GET" || method === "PUT" && siteRoute[2] === "attendance");
    if (!isSignOut && !isWorkspace && !isSiteRequest) throw new ApiError(404, "This mobile action is unavailable.");

    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? "")?.[1];
    const key = token ? tokenKey(token) : "";
    const session = sessions.get(key);
    if (!session || session.expiresAt <= Date.now()) {
      sessions.delete(key);
      throw signedOut();
    }
    if (isSignOut) {
      sessions.delete(key);
      await session.client.auth.signOut({ scope: "local" }).catch(() => {});
      return json(response, 204);
    }
    const identity = await session.client.auth.getUser();
    if (identity.error) {
      if (identity.error.status && identity.error.status < 500 && identity.error.status !== 429 ||
          identity.error.name === "AuthSessionMissingError") {
        sessions.delete(key);
        throw signedOut();
      }
      throw new ApiError(503, "Could not check your session. Try again.");
    }
    if (!identity.data.user) throw signedOut();
    const user = identity.data.user;
    if (isWorkspace) return json(response, 200, await workspace(session.client, user));
    const [, siteId, action] = siteRoute!;
    const context = await requireSite(session.client, user, siteId);
    if (action === "metrics") return json(response, 200, await metricGroups(session.client, context));
    if (action === "references") return json(response, 200, await references(session.client, context, url.searchParams.get("metric")));
    const date = requireDay(context, url.searchParams.get("date"));
    if (action === "on-site") return json(response, 200, await dailyActivity(session.client, user.id, context, date));
    const day = method === "PUT"
      ? await saveAttendance(session.client, context, date, await readJson(request))
      : await attendanceDay(session.client, context, date);
    return json(response, 200, day);
  }

  return (request, response) => {
    void handle(request, response).catch(error => {
      if (error instanceof ApiError) {
        json(response, error.status, { error: error.message });
      } else {
        // Keep credentials, record bodies and raw database errors off the wire and out of logs.
        console.error("Mobile request failed:", request.method, error instanceof Error ? error.name : "Data API error");
        json(response, 503, { error: "Could not load or save site data. Try again." });
      }
    });
  };
}
