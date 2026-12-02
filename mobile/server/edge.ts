import staging from "../staging.json";
import { createMobileHandler } from "./api";
import { PostgresMobileSessions } from "./postgres-sessions";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

function required(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error("Missing mobile API environment variable " + name);
  return value;
}

const supabaseUrl = required("SUPABASE_URL").replace(/\/$/, "");
if (supabaseUrl !== staging.supabaseOrigin) throw new Error("This mobile Edge Function is configured for ConStat staging.");
const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}") as Record<string, string>;
const publishableKey = publishableKeys.default ?? required("SUPABASE_ANON_KEY");
// Hosted workers never read or write the local SQLite database or local QA configuration.
const sessions = new PostgresMobileSessions(required("SUPABASE_DB_URL"), required("MOBILE_SESSION_KEY"));
Deno.serve(createMobileHandler({ supabaseUrl, publishableKey, sessions }, "/" + staging.functionName));
