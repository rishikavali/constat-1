// Disposable localhost only. Never reads .env.local or forwards hosted keys.
import { execFileSync, spawn } from "node:child_process";
const raw = execFileSync("supabase", ["status", "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const values = Object.fromEntries(raw.split("\n").map(line => line.match(/^([A-Z_]+)="(.*)"$/)).filter(Boolean).map(m => [m[1], m[2]]));
const url = new URL(values.API_URL);
if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("Local target required.");
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: url.origin,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: values.ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: values.SERVICE_ROLE_KEY,
  NEXT_PUBLIC_RAZORPAY_TEST_CHECKOUT_ENABLED: "true", RAZORPAY_TEST_CHECKOUT_ENABLED: "false",
  RAZORPAY_TEST_ENTITLEMENTS_ENABLED: "false", RAZORPAY_TEST_SITE_BILLING_ENABLED: "false",
  RAZORPAY_TEST_WEBHOOK_ENABLED: "false", RAZORPAY_TEST_RECONCILE_ENABLED: "false",
  CONSTAT_DEPLOYMENT_ENV: "local", RAZORPAY_LIVE_ENABLED: "false",
  NEXT_PUBLIC_RAZORPAY_LIVE_CHECKOUT_ENABLED: "false", RAZORPAY_LIVE_CHECKOUT_ENABLED: "false",
  RAZORPAY_LIVE_WEBHOOK_ENABLED: "false", RAZORPAY_LIVE_ENTITLEMENTS_ENABLED: "false",
  RAZORPAY_LIVE_SITE_BILLING_ENABLED: "false", RAZORPAY_LIVE_RECONCILE_ENABLED: "false",
  PLAYWRIGHT_TEST_BASE_URL: "http://127.0.0.1:3100" };
const mode = process.argv[2];
const command = mode === "build" ? ["node_modules/next/dist/bin/next", "build", "--webpack"]
  : ["server", "production-server"].includes(mode) ? ["node_modules/next/dist/bin/next", mode === "server" ? "dev" : "start", ...(mode === "server" ? ["--webpack"] : []), "--hostname", "127.0.0.1", "--port", "3100"]
  : ["node_modules/@playwright/test/cli.js", "test", ...(mode === "full" ? [] : ["tests/e2e/site-billing.spec.ts", "tests/e2e/company-billing-draft.spec.ts"]), "--workers=1"];
const child = spawn(process.execPath, command, { env, stdio: "inherit" });
child.on("exit", code => { process.exitCode = code ?? 1; });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
