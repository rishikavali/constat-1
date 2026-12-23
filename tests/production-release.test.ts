import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { cloudflare, projectUrl, validateConfig, verifyProductionTarget, verifyRevision } from "../scripts/production-release.mjs";

const config = JSON.parse(readFileSync("wrangler.production.jsonc", "utf8"));
const name = "constat-production";
const staging = "constat-staging";
const zone = "a".repeat(32);
const stagingRef = "ckyhjqyswmswewmkwcnb";
const productionRef = "uubyyzruuggdcaoybzqt";

it("preserves protected version URLs without enabling the primary workers.dev URL", () => {
  validateConfig(config);
  expect(config).toMatchObject({ workers_dev: false, preview_urls: true });
  const tested = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  expect(config.compatibility_date).toBe(tested.compatibility_date);
  expect(config.compatibility_flags).toEqual(tested.compatibility_flags);
  expect(config.assets).toEqual(tested.assets);
  expect(config.images).toEqual(tested.images);
  expect(tested.triggers.crons).toEqual(["0 3 * * *"]);
});

it.each([
  { name: staging }, { main: "worker.mjs" }, { workers_dev: true }, { preview_urls: undefined }, { preview_urls: false },
  { account_id: zone }, { env: { staging: {} } },
  { services: [{ binding: "WORKER_SELF_REFERENCE", service: staging }] },
  { services: [{ ...config.services[0], environment: "staging" }] },
  { triggers: { crons: [], events: [{ type: "queue" }] } },
  { routes: [{ pattern: "constat.in", custom_domain: true }] },
  { route: "constat.in/*" }, { routes: ["www.constat.in/*"] }, { triggers: { crons: ["0 3 * * *"] } },
  { vars: { ...config.vars, RAZORPAY_LIVE_ENABLED: "true" } },
  { vars: { ...config.vars, RAZORPAY_TEST_WEBHOOK_ENABLED: "true" } },
])("rejects an unsafe config %#", override => {
  expect(() => validateConfig({ ...config, ...override })).toThrow();
});

it("only accepts the approved production project and derives the full origin", () => {
  for (const ref of [undefined, "", stagingRef, "https://prod.example", "a".repeat(20), "a".repeat(20) + "/"]) {
    expect(() => projectUrl(ref)).toThrow();
  }
  expect(projectUrl("uubyyzruuggdcaoybzqt")).toBe("https://uubyyzruuggdcaoybzqt.supabase.co");
});

const sha = "c".repeat(40);
const versionId = "1234abcd-1111-4444-8888-0123456789ab";
const subdomain = { enabled: false, previews_enabled: true, preview_url_suffix: "-constat-production.yadavrishik22.workers.dev" };
const domain = { hostname: "constat.in", service: name, environment: "production", zone_id: zone,
  zone_name: "constat.in", enabled: true, previews_enabled: false };
const www = { ...domain, hostname: "www.constat.in" };
const vars = { ...config.vars, NEXT_PUBLIC_SUPABASE_URL: projectUrl(productionRef),
  CONSTAT_LIVE_SUPABASE_PROJECT_REF: productionRef };
const target = {
  worker: { id: "b49e9c9004c94228924abd4a28a16d69", name, subdomain },
  domains: [www, domain], routes: [], schedules: { schedules: [] },
  secrets: [{ name: "SUPABASE_SERVICE_ROLE_KEY", type: "secret_text" }],
  deployments: { deployments: [{ versions: [{ percentage: 100, version_id: versionId }] }] },
  vars, service: name,
};

function remote(changes: object = {}) {
  const values: Record<string, unknown> = { ...target, ...changes };
  return async (path: string) => {
    if (path === "/workers/" + target.worker.id) return values.worker;
    if (path === "/domains?service=" + name) return values.domains;
    if (path === "/zones/" + zone + "/workers/routes") return values.routes;
    if (path === "/scripts/" + name + "/versions/" + versionId) {
      return { annotations: { "workers/message": sha }, resources: { bindings: [
        ...Object.entries(values.vars as object).map(([name, text]) => ({ name, text })),
        ...target.secrets,
        { name: "WORKER_SELF_REFERENCE", service: values.service, environment: "production" },
      ] } };
    }
    if (path.startsWith("/scripts/" + name + "/")) return values[path.split("/").at(-1)!];
    throw new Error("Unexpected API call");
  };
}

const preview = "1234abcd" + subdomain.preview_url_suffix;
const loginPath = "/login?next=%2Fdashboard";
const accessUrl = "https://yadavrishik22.cloudflareaccess.com/cdn-cgi/access/login/" + preview;

function serveHosts(overrides: Record<string, () => Response> = {}) {
  const hosts: Record<string, () => Response> = {
    [preview]: () => Response.redirect(accessUrl + "?test=1", 302),
    "constat.in": () => Response.redirect("https://www.constat.in" + loginPath, 307),
    "www.constat.in": () => new Response("ConStat"),
    ...overrides,
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const { hostname, protocol, pathname, search } = new URL(url);
    expect(protocol).toBe("https:");
    expect(pathname + search).toBe(loginPath);
    expect(init.redirect).toBe("manual");
    expect(init.headers).toBeUndefined();
    return hosts[hostname]();
  }));
}

afterEach(() => vi.unstubAllGlobals());

it("accepts only the first page of deployment history and requires full routing inventories", async () => {
  const read = cloudflare({ CLOUDFLARE_ACCOUNT_ID: zone, CLOUDFLARE_API_TOKEN: "fixture" });
  const page = (page: number) => Response.json({
    success: true, result: target.deployments, result_info: { page, total_pages: 2 },
  });
  vi.stubGlobal("fetch", vi.fn(async () => page(1)));
  await expect(read("/scripts/constat-staging/deployments")).resolves.toEqual(target.deployments);
  await expect(read("/domains?service=" + name)).rejects.toThrow(/Incomplete/);
  await expect(read("/zones/" + zone + "/workers/routes")).rejects.toThrow(/Incomplete/);
  vi.stubGlobal("fetch", vi.fn(async () => page(2)));
  await expect(read("/scripts/constat-production/deployments")).rejects.toThrow(/Incomplete/);
});

it("accepts the approved live target before release and verifies the exact SHA afterwards", async () => {
  serveHosts();
  await verifyProductionTarget(remote(), zone);
  await verifyProductionTarget(remote({ domains: [domain, www] }), zone, sha);
  expect(fetch).toHaveBeenCalledTimes(6);
  await expect(verifyProductionTarget(remote(), zone, "d".repeat(40))).rejects.toThrow(/revision/);
});

it.each([
  { worker: { ...target.worker, name: staging } },
  { worker: { ...target.worker, id: "replaced" } },
  ...[{ enabled: true }, { previews_enabled: false }, { preview_url_suffix: "-other.workers.dev" }]
    .map(change => ({ worker: { ...target.worker, subdomain: { ...subdomain, ...change } } })),
  { routes: [{ script: name }] }, { routes: [{ pattern: "constat.in/*", script: staging }] },
  { domains: [] }, { domains: [domain] }, { domains: [www] }, { domains: [domain, domain] },
  { domains: [www, www] }, { domains: [domain, www, { ...domain, hostname: "extra.constat.in" }] },
  ...[{ hostname: "extra.constat.in" }, { service: staging }, { environment: "preview" },
    { zone_name: "example.com" }, { zone_id: "b".repeat(32) }, { enabled: false }, { previews_enabled: true }]
    .flatMap(change => [{ domains: [{ ...domain, ...change }, www] }, { domains: [domain, { ...www, ...change }] }]),
  { service: staging },
  ...[{ NEXT_PUBLIC_SUPABASE_URL: "https://" + stagingRef + ".supabase.co" },
    { CONSTAT_LIVE_SUPABASE_PROJECT_REF: stagingRef }, { CONSTAT_DEPLOYMENT_ENV: "staging" },
    { RAZORPAY_LIVE_CHECKOUT_ENABLED: "true" }, { RAZORPAY_TEST_SITE_BILLING_ENABLED: "true" }]
    .map(change => ({ vars: { ...vars, ...change } })),
  { schedules: { schedules: [{ cron: "0 3 * * *" }] } }, { secrets: [] },
  { secrets: [...target.secrets, { name: "RAZORPAY_TEST_KEY_SECRET" }] },
])("stops before deploying to an unsafe hosted target %#", async changes => {
  serveHosts();
  await expect(verifyProductionTarget(remote(changes), zone)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  [preview, () => new Response("ConStat"), /Access/],
  [preview, () => Response.redirect(accessUrl + ".other", 302), /Access/],
  ["constat.in", () => Response.redirect("https://www.constat.in/login", 307), /apex redirect/],
  ["constat.in", () => Response.redirect("https://www.constat.in" + loginPath, 308), /apex redirect/],
  ["constat.in", () => Response.redirect("https://constat.in" + loginPath, 307), /apex redirect/],
  ["www.constat.in", () => Response.redirect("https://constat.in" + loginPath, 308), /public ConStat/],
  ["www.constat.in", () => Response.redirect(accessUrl, 302), /public ConStat/],
])("rejects a broken public or private hostname %s %#", async (host, response, error) => {
  serveHosts({ [host]: response });
  await expect(verifyProductionTarget(remote(), zone)).rejects.toThrow(error);
});

it("requires the exact SHA on the Worker serving all staging traffic", async () => {
  const version = { percentage: 100, version_id: "v1" };
  const sha = "a".repeat(40);
  const read = async (path: string) => {
    if (path === "/scripts/constat-staging/deployments") return { deployments: [{ versions: [version] }] };
    if (path !== "/scripts/constat-staging/versions/v1") throw new Error("Unexpected version");
    return { annotations: { "workers/message": sha }, resources: { bindings: [
      { name: "CONSTAT_DEPLOYMENT_ENV", text: "staging" },
      { name: "NEXT_PUBLIC_SUPABASE_URL", text: "https://" + stagingRef + ".supabase.co" },
      { name: "RAZORPAY_LIVE_ENABLED", text: "false" },
      { name: "WORKER_SELF_REFERENCE", service: staging },
    ] } };
  };
  await verifyRevision(read, staging, sha);
  await expect(verifyRevision(read, staging, "b".repeat(40))).rejects.toThrow();
  version.percentage = 99;
  await expect(verifyRevision(read, staging, sha)).rejects.toThrow();
});
