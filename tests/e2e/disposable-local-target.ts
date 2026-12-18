import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const loopback = (url: URL) => url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
let checkedStack: { workdir: string; apiOrigin: string; container: string } | undefined;

export function localDatabaseContainer(api: URL) {
  if (!loopback(api)) throw new Error("Use a disposable local ConStat database.");
  const workdir = process.env.CONSTAT_E2E_STACK_DIR;
  if (workdir) {
    if (checkedStack?.workdir === workdir && checkedStack.apiOrigin === api.origin) return checkedStack.container;
    const config = readFileSync(join(workdir, "supabase", "config.toml"), "utf8");
    const project = /^project_id\s*=\s*"([\w-]+)"$/m.exec(config)?.[1];
    if (!project) throw new Error("The disposable stack needs a valid local project ID.");
    const status = JSON.parse(execFileSync("supabase", ["status", "--workdir", workdir, "-o", "json"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }));
    const runningApi = new URL(status.API_URL);
    if (!loopback(runningApi) || runningApi.port !== api.port)
      throw new Error("The test API must match the disposable Supabase stack.");
    checkedStack = { workdir, apiOrigin: api.origin, container: `supabase_db_${project}` };
    return checkedStack.container;
  }
  if (api.port === "55321") return "supabase_db_constat-access-qa";
  if (api.port === "54321") return "supabase_db_constat-1";
  throw new Error("Set CONSTAT_E2E_STACK_DIR to the disposable Supabase workspace.");
}

export function requireDisposableLocalTarget(api: URL, app: URL, standardPorts = ["3000"]) {
  localDatabaseContainer(api);
  const allowedPort = process.env.CONSTAT_E2E_STACK_DIR
    ? app.origin === new URL(process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000").origin && !!app.port
    : (api.port === "55321" ? ["3013"] : standardPorts).includes(app.port);
  if (!loopback(app) || !allowedPort || !process.env.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error("Disposable local app and Supabase required.");
}
