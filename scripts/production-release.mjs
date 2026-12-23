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
const apex = "constat.in";
const canonicalHost = "www." + apex;
const previewSuffix = "-constat-production.yadavrishik22.workers.dev";
const billingFlags = ["RAZORPAY_LIVE_ENABLED", ...["LIVE", "TEST"].flatMap(mode =>
  ["CHECKOUT", "SITE_BILLING", "ENTITLEMENTS", "RECONCILE", "WEBHOOK"].map(flag =>
    `RAZORPAY_${mode}_${flag}_ENABLED`))];

function requireCheck(ok, message) {
  if (!ok) throw new Error(message);
}

export function validateConfig(config) {
  requireCheck(config.name === production && config.main === ".open-next/worker.js" &&
    config.services?.length === 1 && config.services[0].service === production &&
    (config.services[0].environment === undefined || config.services[0].environment === "production") &&
    config.services[0].binding === "WORKER_SELF_REFERENCE", "Unexpected production Worker or service.");
  // Without an explicit override, Wrangler disables previews along with workers.dev.
  // Keep version URLs behind Access and leave both Custom Domains managed in Cloudflare.
  requireCheck(config.workers_dev === false && config.preview_urls === true &&
    !["routes", "route", "env", "account_id"].some(key => key in config) &&
    Array.isArray(config.triggers?.crons) && config.triggers.crons.length === 0 && !("events" in config.triggers),
    "Production releases must preserve hosted routing and have no scheduled jobs.");
  requireCheck(config.vars?.CONSTAT_DEPLOYMENT_ENV === "production" &&
    Object.keys(config.vars).length === billingFlags.length + 1 &&
    billingFlags.every(key => config.vars[key] === "false"), "Unexpected production variables.");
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

export function cloudflare(env) {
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
    // Deployment history is newest first. Only that endpoint can use page one
    // alone. Domain, route and secret inventories must still be complete.
    const latest = /^\/scripts\/constat-(staging|production)\/deployments$/.test(path);
    const complete = latest ? (data.result_info?.page ?? 1) === 1 : !(data.result_info?.total_pages > 1);
    requireCheck(data.success && data.result && complete,
      "Incomplete Cloudflare target information.");
    return data.result;
  };
}

async function activeVersion(read, name) {
  const prefix = "/scripts/" + name;
  const { deployments } = await read(prefix + "/deployments");
  const versions = deployments[0]?.versions;
  requireCheck(versions?.length === 1 && versions[0].percentage === 100, "Expected one active Worker version.");
  const id = versions[0].version_id;
  const v = await read(prefix + "/versions/" + id);
  const bindings = Object.fromEntries(v.resources.bindings.map(b => [b.name, b]));
  const isStaging = name === "constat-staging";
  const url = isStaging ? "https://" + stagingRef + ".supabase.co" : projectUrl(productionRef);
  requireCheck(bindings.CONSTAT_DEPLOYMENT_ENV?.text === (isStaging ? "staging" : "production") &&
    bindings.NEXT_PUBLIC_SUPABASE_URL?.text === url && bindings.WORKER_SELF_REFERENCE?.service === name &&
    bindings.RAZORPAY_LIVE_ENABLED?.text === "false", "Unexpected deployment bindings.");
  if (!isStaging) {
    requireCheck(name === production && bindings.CONSTAT_LIVE_SUPABASE_PROJECT_REF?.text === productionRef &&
      bindings.WORKER_SELF_REFERENCE.environment === "production" &&
      bindings.SUPABASE_SERVICE_ROLE_KEY?.type === "secret_text" &&
      billingFlags.every(key => bindings[key]?.text === "false"), "Unexpected production project or billing bindings.");
  }
  return { id, sha: v.annotations?.["workers/message"] };
}

export async function verifyRevision(read, name, sha) {
  const active = await activeVersion(read, name);
  requireCheck(active.sha === sha, "The active Worker revision does not match main.");
  console.log(name, "serves", sha);
  return active;
}

// These requests are anonymous. Never forward the Cloudflare API token or follow
// a redirect to Access when testing the actual response from each hostname.
async function verifyHostnames(version) {
  requireCheck(/^[a-f0-9]{8}-/.test(version), "Invalid production version ID.");
  const preview = version.slice(0, 8) + previewSuffix;
  const path = "/login?next=%2Fdashboard";
  const probe = host => fetch("https://" + host + path, {
    redirect: "manual", signal: AbortSignal.timeout(15000),
  });
  const [gate, redirect, login] = await Promise.all([probe(preview), probe(apex), probe(canonicalHost)]);
  requireCheck(gate.status === 302 && gate.headers.get("location")?.split("?")[0] ===
    "https://yadavrishik22.cloudflareaccess.com/cdn-cgi/access/login/" + preview,
    "The production version URL must require Cloudflare Access.");
  // Keep the reverse redirect temporary while browsers can still hold the old www 308.
  requireCheck(redirect.status === 307 && redirect.headers.get("location") === "https://" + canonicalHost + path,
    "The apex redirect must preserve the path and query on HTTPS www.");
  requireCheck(login.status === 200 && (await login.text()).includes("ConStat"),
    "The public ConStat login must be available without Access.");
}

export async function verifyProductionTarget(read, zone, expectedSha) {
  requireCheck(/^[a-f0-9]{32}$/.test(zone ?? ""), "Missing production zone ID for read-only route checks.");
  const worker = await read("/workers/" + workerId);
  requireCheck(worker.id === workerId && worker.name === production &&
    worker.subdomain?.enabled === false && worker.subdomain.previews_enabled === true &&
    worker.subdomain.preview_url_suffix === previewSuffix,
    "Unexpected production Worker or workers.dev settings.");
  const prefix = "/scripts/" + production;
  const domains = await read("/domains?service=" + production);
  const routes = await read("/zones/" + zone + "/workers/routes");
  const schedules = await read(prefix + "/schedules");
  const hosts = [apex, canonicalHost];
  requireCheck(Array.isArray(domains) && domains.length === hosts.length &&
    hosts.every(host => domains.some(domain => domain.hostname === host &&
      domain.service === production && domain.environment === "production" &&
      domain.zone_name === apex && domain.zone_id === zone &&
      domain.enabled === true && domain.previews_enabled === false)),
    "Expected exactly constat.in and www.constat.in on the production Worker.");
  const crons = schedules.schedules ?? schedules;
  requireCheck(Array.isArray(routes) && routes.length === 0 && Array.isArray(crons) && crons.length === 0,
    "Unexpected Workers Routes or scheduled jobs.");
  const secrets = await read(prefix + "/secrets");
  requireCheck(secrets.length === 1 && secrets[0].name === "SUPABASE_SERVICE_ROLE_KEY" &&
    secrets[0].type === "secret_text", "Expected only the dedicated production Supabase service binding.");
  // Before upload the current production SHA may differ from the staged candidate.
  const active = expectedSha === undefined ? await activeVersion(read, production)
    : await verifyRevision(read, production, expectedSha);
  await verifyHostnames(active.id);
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
  await verifyProductionTarget(read, env.PRODUCTION_CLOUDFLARE_ZONE_ID);
  const tip = execFileSync("git", ["ls-remote", "origin", "refs/heads/main"], { encoding: "utf8" });
  requireCheck(tip.split(/\s/)[0] === env.GITHUB_SHA, "GitHub main has moved.");
  execFileSync("node_modules/.bin/wrangler", ["deploy", "--config", configFile, "--name", production,
    "--minify", "--message", env.GITHUB_SHA, "--var", "NEXT_PUBLIC_SUPABASE_URL:" + url,
    "--var", "CONSTAT_LIVE_SUPABASE_PROJECT_REF:" + env.PRODUCTION_SUPABASE_PROJECT_REF], { stdio: "inherit" });
  await verifyProductionTarget(read, env.PRODUCTION_CLOUDFLARE_ZONE_ID, env.GITHUB_SHA);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  validateConfig(JSON.parse(readFileSync(configFile, "utf8")));
  if (process.argv[2] === "build") await build(process.argv[3] === "--smoke");
  else await release(process.argv[2]);
}
