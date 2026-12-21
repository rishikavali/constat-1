import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const configFile = "wrangler.production.jsonc";
const buildMarker = ".open-next/production-build.json";
const production = "constat-production";
// A newly created or renamed Worker must be reviewed before CI can target it.
const workerId = "b49e9c9004c94228924abd4a28a16d69";
const stagingRef = "ckyhjqyswmswewmkwcnb";
const productionRef = "uubyyzruuggdcaoybzqt";

function requireCheck(ok, message) {
  if (!ok) throw new Error(message);
}

export function validateConfig(config) {
  requireCheck(config.name === production && config.main === ".open-next/worker.js" &&
    config.services?.length === 1 && config.services[0].service === production &&
    config.services[0].binding === "WORKER_SELF_REFERENCE", "Unexpected production Worker or service.");
  requireCheck(config.workers_dev === false && config.preview_urls === false &&
    !("routes" in config || "route" in config || "env" in config) &&
    Array.isArray(config.triggers?.crons) && config.triggers.crons.length === 0,
    "Production preparation requires a private Worker with no scheduled jobs.");
  requireCheck(config.vars?.CONSTAT_DEPLOYMENT_ENV === "production" &&
    config.vars.RAZORPAY_LIVE_ENABLED === "false" &&
    Object.entries(config.vars).every(([k, v]) => k === "CONSTAT_DEPLOYMENT_ENV" ||
      (/^RAZORPAY_(LIVE|TEST)_.*ENABLED$/.test(k) && v === "false")), "Unexpected production variables.");
}

export function projectUrl(ref) {
  requireCheck(ref === productionRef, "Set PRODUCTION_SUPABASE_PROJECT_REF to the reviewed Mumbai project.");
  return "https://" + ref + ".supabase.co";
}

async function build(smoke) {
  rmSync(buildMarker, { force: true });
  // OpenNext can include dotenv files in the generated server bundle.
  for (const suffix of ["", ".development", ".production", ".test"]) {
    for (const local of ["", ".local"]) {
      requireCheck(!existsSync(".env" + suffix + local), "Use a clean checkout without dotenv files.");
    }
  }
  const env = process.env;
  requireCheck(!env.SUPABASE_SERVICE_ROLE_KEY && !Object.keys(env).some(k => k.startsWith("RAZORPAY_")),
    "Keep runtime credentials and billing configuration out of the build.");
  const url = smoke ? "https://constat-production.invalid" : projectUrl(env.PRODUCTION_SUPABASE_PROJECT_REF);
  const key = smoke ? "sb_publishable_private_build_only" : env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!smoke) {
    requireCheck(/^sb_publishable_[\w-]+$/.test(key ?? ""), "Missing production Supabase publishable key.");
    const response = await fetch(url + "/auth/v1/settings", {
      headers: { apikey: key }, redirect: "error", signal: AbortSignal.timeout(15000),
    });
    requireCheck(response.ok && response.headers.get("content-type")?.includes("application/json"),
      "Production Supabase did not accept the publishable key.");
  }
  execFileSync("opennextjs-cloudflare", ["build", "--config", configFile], {
    stdio: "inherit",
    env: { ...env, NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
      NEXT_PUBLIC_RAZORPAY_TEST_CHECKOUT_ENABLED: "false", NEXT_PUBLIC_RAZORPAY_LIVE_CHECKOUT_ENABLED: "false" },
  });
  // Never give a smoke build the release marker required by the deploy step.
  if (!smoke) writeFileSync(buildMarker,
    JSON.stringify({ url, sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() }));
}

function cloudflare(env) {
  requireCheck(/^[a-f0-9]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID ?? "") && env.CLOUDFLARE_API_TOKEN,
    "Missing Cloudflare account or Worker credential.");
  return async (path) => {
    const scoped = path.startsWith("/zones/") ? path : "/accounts/" + env.CLOUDFLARE_ACCOUNT_ID + "/workers" + path;
    const response = await fetch("https://api.cloudflare.com/client/v4" + scoped, {
      headers: { Authorization: "Bearer " + env.CLOUDFLARE_API_TOKEN },
      redirect: "error", signal: AbortSignal.timeout(15000),
    });
    requireCheck(response.ok, "Cloudflare read failed for " + path.split("/")[1] + " (HTTP " + response.status + ").");
    const data = await response.json();
    requireCheck(data.success && data.result && !(data.result_info?.total_pages > 1),
      "Incomplete Cloudflare target information.");
    return data.result;
  };
}

export async function verifyRevision(read, name, sha) {
  const prefix = "/scripts/" + name;
  const { deployments } = await read(prefix + "/deployments");
  const versions = deployments[0]?.versions;
  requireCheck(versions?.length === 1 && versions[0].percentage === 100, "Expected one active Worker version.");
  const v = await read(prefix + "/versions/" + versions[0].version_id);
  requireCheck(v.annotations?.["workers/message"] === sha, "The active Worker revision does not match main.");
  const bindings = Object.fromEntries(v.resources.bindings.map(b => [b.name, b]));
  const isStaging = name === "constat-staging";
  const url = isStaging ? "https://" + stagingRef + ".supabase.co" : projectUrl(process.env.PRODUCTION_SUPABASE_PROJECT_REF);
  requireCheck(bindings.CONSTAT_DEPLOYMENT_ENV?.text === (isStaging ? "staging" : "production") &&
    bindings.NEXT_PUBLIC_SUPABASE_URL?.text === url && bindings.WORKER_SELF_REFERENCE?.service === name &&
    bindings.RAZORPAY_LIVE_ENABLED?.text === "false", "Unexpected deployment bindings.");
  console.log(name, "serves", sha);
}

export async function verifyPrivateTarget(read, zone) {
  requireCheck(/^[a-f0-9]{32}$/.test(zone ?? ""), "Missing production zone ID for read-only route checks.");
  const worker = await read("/workers/" + workerId);
  requireCheck(worker.id === workerId && worker.name === production &&
    worker.subdomain?.enabled === false && worker.subdomain.previews_enabled === false,
    "Pinned production Worker unavailable or publicly addressable.");
  const prefix = "/scripts/" + production;
  const domains = await read("/domains?service=" + production);
  const routes = await read("/zones/" + zone + "/workers/routes");
  const schedules = await read(prefix + "/schedules");
  requireCheck(Array.isArray(domains) && !domains.length && Array.isArray(routes) &&
    !routes.some(r => r.script === production) && (schedules.schedules ?? schedules).length === 0,
    "Refusing an attached or scheduled production target.");
  const secrets = await read(prefix + "/secrets");
  requireCheck(secrets.length === 1 && secrets[0].name === "SUPABASE_SERVICE_ROLE_KEY" &&
    secrets[0].type === "secret_text", "Expected only the dedicated production Supabase service binding.");
}

async function release(command) {
  const env = process.env;
  requireCheck(env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.GITHUB_REF === "refs/heads/main" &&
    /^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? ""), "Only manual releases from main are supported.");
  const read = cloudflare(env);
  if (command === "staging") return verifyRevision(read, "constat-staging", env.GITHUB_SHA);
  requireCheck(command === "deploy", "Unknown release operation.");
  const url = projectUrl(env.PRODUCTION_SUPABASE_PROJECT_REF);
  const marker = JSON.parse(readFileSync(buildMarker, "utf8"));
  requireCheck(marker.url === url && marker.sha === env.GITHUB_SHA, "Rebuild the approved main revision.");
  await verifyPrivateTarget(read, env.PRODUCTION_CLOUDFLARE_ZONE_ID);
  const tip = execFileSync("git", ["ls-remote", "origin", "refs/heads/main"], { encoding: "utf8" });
  requireCheck(tip.split(/\s/)[0] === env.GITHUB_SHA, "GitHub main has moved.");
  execFileSync("node_modules/.bin/wrangler", ["deploy", "--config", configFile, "--name", production,
    "--minify", "--message", env.GITHUB_SHA, "--var", "NEXT_PUBLIC_SUPABASE_URL:" + url,
    "--var", "CONSTAT_LIVE_SUPABASE_PROJECT_REF:" + env.PRODUCTION_SUPABASE_PROJECT_REF], { stdio: "inherit" });
  await verifyPrivateTarget(read, env.PRODUCTION_CLOUDFLARE_ZONE_ID);
  await verifyRevision(read, production, env.GITHUB_SHA);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  validateConfig(JSON.parse(readFileSync(configFile, "utf8")));
  if (process.argv[2] === "build") await build(process.argv[3] === "--smoke");
  else await release(process.argv[2]);
}
