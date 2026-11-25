import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createSecureServer } from "node:https";
import { join } from "node:path";
import { createMobileApi } from "./node-api";
import { MobileSessions } from "./sessions";

const host = process.env.MOBILE_API_HOST ?? "127.0.0.1";
const port = Number(process.env.MOBILE_API_PORT ?? 4784);
const { MOBILE_SUPABASE_URL, MOBILE_SUPABASE_PUBLISHABLE_KEY, MOBILE_TLS_CERT, MOBILE_TLS_KEY } = process.env;
if (!MOBILE_SUPABASE_URL || !MOBILE_SUPABASE_PUBLISHABLE_KEY) {
  throw new Error("Set MOBILE_SUPABASE_URL and MOBILE_SUPABASE_PUBLISHABLE_KEY for the QA backend.");
}
const supabase = new URL(MOBILE_SUPABASE_URL);
const loopback = (name: string) => ["localhost", "127.0.0.1", "::1", "[::1]"].includes(name);
if (!(supabase.protocol === "https:" || supabase.protocol === "http:" && loopback(supabase.hostname))) {
  throw new Error("Use HTTPS for hosted Supabase or a loopback URL for the local QA stack.");
}
if (Boolean(MOBILE_TLS_CERT) !== Boolean(MOBILE_TLS_KEY)) throw new Error("Provide both TLS certificate and key paths.");
const tls = MOBILE_TLS_CERT && MOBILE_TLS_KEY;
if (!tls && !loopback(host) && !(process.env.MOBILE_LAN_QA === "1" && loopback(supabase.hostname))) {
  throw new Error("Remote device connections require TLS. MOBILE_LAN_QA=1 is available for disposable local accounts.");
}
const sessions = new MobileSessions(process.env.MOBILE_SESSION_DIR ?? join(__dirname, ".session-state"));
const api = createMobileApi({ supabaseUrl: supabase.origin, publishableKey: MOBILE_SUPABASE_PUBLISHABLE_KEY, sessions });
const server = tls
  ? createSecureServer({ cert: readFileSync(MOBILE_TLS_CERT!), key: readFileSync(MOBILE_TLS_KEY!) }, api)
  : createServer(api);
server.on("close", () => sessions.close());
server.listen(port, host, () => {
  const address = server.address();
  if (address && typeof address !== "string") {
    console.info("ConStat mobile API listening on " + (tls ? "https://" : "http://") + host + ":" + address.port);
  }
});
