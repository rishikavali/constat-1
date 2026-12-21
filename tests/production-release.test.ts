import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { projectUrl, validateConfig, verifyPrivateTarget, verifyRevision } from "../scripts/production-release.mjs";

const config = JSON.parse(readFileSync("wrangler.production.jsonc", "utf8"));
const name = "constat-production";
const staging = "constat-staging";
const zone = "a".repeat(32);
const stagingRef = "ckyhjqyswmswewmkwcnb";

it("packages OpenNext directly without staging jobs or public hostnames", () => {
  validateConfig(config);
  const tested = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  expect(config.compatibility_date).toBe(tested.compatibility_date);
  expect(config.compatibility_flags).toEqual(tested.compatibility_flags);
  expect(config.assets).toEqual(tested.assets);
  expect(config.images).toEqual(tested.images);
  expect(tested.triggers.crons).toEqual(["0 3 * * *"]);
});

it.each([
  { name: staging }, { main: "worker.mjs" }, { workers_dev: true }, { preview_urls: true },
  { services: [{ binding: "WORKER_SELF_REFERENCE", service: staging }] },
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

const target = {
  worker: { id: "b49e9c9004c94228924abd4a28a16d69", name, subdomain: { enabled: false, previews_enabled: false } },
  domains: [], routes: [], schedules: { schedules: [] },
  secrets: [{ name: "SUPABASE_SERVICE_ROLE_KEY", type: "secret_text" }],
};

function remote(changes: object) {
  const values: Record<string, unknown> = { ...target, ...changes };
  return async (path: string) => {
    if (path === "/workers/" + target.worker.id) return values.worker;
    if (path === "/domains?service=" + name) return values.domains;
    if (path === "/zones/" + zone + "/workers/routes") return values.routes;
    if (path.startsWith("/scripts/" + name + "/")) return values[path.split("/").at(-1)!];
    throw new Error("Unexpected API call");
  };
}

it("allows the pinned, private target with a service key and no payment bindings", async () => {
  await verifyPrivateTarget(remote({}), zone);
});

it.each([
  { worker: { ...target.worker, name: staging } },
  { worker: { ...target.worker, id: "replaced" } },
  { worker: { ...target.worker, subdomain: { enabled: true, previews_enabled: false } } },
  { routes: [{ script: name }] }, { domains: [{ hostname: "constat.in" }] },
  { schedules: { schedules: [{ cron: "0 3 * * *" }] } }, { secrets: [] },
  { secrets: [...target.secrets, { name: "RAZORPAY_TEST_KEY_SECRET" }] },
])("stops before deploying to an unsafe hosted target %#", async changes => {
  await expect(verifyPrivateTarget(remote(changes), zone)).rejects.toThrow();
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
