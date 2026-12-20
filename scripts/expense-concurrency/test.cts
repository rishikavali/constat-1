import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, openSync, readFileSync } from "node:fs";
import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
const [run, website, mobile] = process.argv.slice(2).map(path => resolve(path));
/* eslint-disable @typescript-eslint/no-require-imports -- Resolve dependencies and TypeScript entry points from the isolated QA worktrees at runtime. */
const { chromium, expect } = require(resolve(website, "node_modules/@playwright/test"));
const { createClient } = require(resolve(mobile, "node_modules/@supabase/supabase-js"));
const { kolkataDay } = require(resolve(mobile, "src/lib/dashboard-date-range.ts"));
const { createMobileApi } = require(resolve(mobile, "mobile/server/node-api.ts"));
const { MobileSessions } = require(resolve(mobile, "mobile/server/sessions.ts"));
/* eslint-enable @typescript-eslint/no-require-imports */
const device = process.env.EXPENSE_QA_SIMULATOR!;
const axe = process.env.EXPENSE_QA_AXE ?? "/private/tmp/constat-native-qa/tools/axe/axe";
const stack = JSON.parse(readFileSync(resolve(run, "stack.private.json"), "utf8"));
const project = /^project_id = "(constat-expense-[a-z0-9]+)"$/m.exec(readFileSync(resolve(run, "stack/supabase/config.toml"), "utf8"))?.[1];
const upstream = new URL(stack.API_URL);
assert(project && upstream.origin === "http://127.0.0.1:57321", "A dedicated local expense stack is required");

const publishableKey = stack.PUBLISHABLE_KEY ?? stack.ANON_KEY;
const adminKey = stack.SERVICE_ROLE_KEY ?? stack.SECRET_KEY;
const webRelay = "http://127.0.0.1:57331";
const app = "http://localhost:3016";
const bill = resolve(run, "synthetic-bill.jpg");
const date = kolkataDay();
const exec = promisify(execFile);
const command = async (path: string, args: string[]) => (await exec(path, args, { timeout: 40_000, maxBuffer: 4_000_000 })).stdout;
const log = (event: string, detail: object = {}) => {
  const line = JSON.stringify({ event, time: new Date().toISOString(), ...detail });
  appendFileSync(resolve(run, "evidence.jsonl"), line + "\n", { mode: 0o600 });
  console.log(line);
};
const client = (key = publishableKey) => createClient(upstream.origin, key, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = client(adminKey);
function checked<T>({ data, error }: { data: T; error: { message: string } | null }) {
  if (error) throw new Error(error.message);
  return data;
}

async function fixture() {
  const suffix = randomUUID().slice(0, 8);
  const siteName = "Expense QA " + suffix;
  const company = checked(await admin.from("organizations").insert({ name: siteName }).select("id").single())!;
  async function account(name: string, role: "super_admin" | "employee") {
    const email = `${name[0].toLowerCase()}${suffix}@example.test`;
    const password = `Qa1${randomUUID().slice(0, 8)}!`;
    checked(await admin.from("employee_invitations").insert({ organization_id: company.id, invitee_email: email,
      expires_at: new Date(Date.now() + 86400000).toISOString() }));
    const { user } = checked(await admin.auth.admin.createUser({ email, password,
      user_metadata: { full_name: `QA ${name} Supervisor`, username: `expense_${name.toLowerCase()}_${suffix}` } }));
    assert(user);
    checked(await admin.auth.admin.updateUserById(user.id, { email_confirm: true }));
    checked(await admin.from("organization_memberships").insert({ organization_id: company.id, profile_id: user.id,
      role, status: "approved", approved_at: new Date().toISOString() }));
    return { id: user.id, email, password };
  }
  const owner = await account("Setup", "super_admin");
  const web = { ...await account("Website", "employee"), description: "Website gravel " + suffix, amount: 125.25 };
  const mobile = { ...await account("Mobile", "employee"), description: "Mobile transport " + suffix, amount: 248.75 };
  const site = checked(await admin.from("projects").insert({ organization_id: company.id, name: siteName,
    site_name: siteName, location: "Disposable local fixture", requires_payment: false, created_by: owner.id }).select("id").single())!;
  assert.match(site.id, /^[0-9a-f-]{36}$/);
  // Same grandfathered free-site fixture as Website tests/e2e/local-owner-fixture.ts.
  // Only seed the site date here. Both clients save under their normal Employee sessions.
  const seeded = execFileSync("docker", ["exec", "supabase_db_" + project, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", "-Atc",
    `begin; set local session_replication_role = replica; update public.projects set start_date = '${date}' where id = '${site.id}' and requires_payment = false; commit;`], { encoding: "utf8" });
  assert.match(seeded, /UPDATE 1/);
  const ownerClient = client();
  checked(await ownerClient.auth.signInWithPassword(owner));
  checked(await ownerClient.from("project_memberships").insert([web, mobile].map(actor => ({ organization_id: company.id,
    project_id: site.id, profile_id: actor.id, status: "active", tracking_view_metric_ids: ["accounts"], tracking_metric_ids: ["accounts"] }))));
  return { companyId: company.id, siteId: site.id, siteName, web, mobile };
}

type Side = "website" | "mobile";
type Interval = { start: number; end?: number; status?: number; session: string; creator: string; id: string };
const intervals = new Map<Side, Interval>();
const arrived = new Map<Side, () => void>();
let barrierReleased = false;
const servers: ReturnType<typeof createServer>[] = [];
function listen(port: number, handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  servers.push(server);
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
}
function relay(side: Side) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", chunk => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const inserting = req.method === "POST" && req.url?.split("?")[0] === "/rest/v1/account_entries";
      const forward = () => {
        let interval: Interval | undefined;
        if (inserting && !intervals.has(side)) {
          const claims = JSON.parse(Buffer.from(req.headers.authorization!.split(".")[1], "base64url").toString());
          interval = { start: 0, creator: claims.sub, session: claims.session_id, id: JSON.parse(body.toString()).id };
          intervals.set(side, interval);
        } else if (inserting) log("additional-upstream-insert", { side });
        const outgoing = request(new URL(req.url!, upstream), { method: req.method, headers: { ...req.headers, host: upstream.host } }, reply => {
          res.writeHead(reply.statusCode!, reply.headers);
          const errorBody: Buffer[] = [];
          if (interval && reply.statusCode! >= 400) reply.on("data", chunk => errorBody.push(chunk));
          reply.once("end", () => {
            if (!interval) return;
            interval.end = performance.now();
            interval.status = reply.statusCode;
            const sqlState = /"code"\s*:\s*"([0-9A-Z]{5})"/.exec(Buffer.concat(errorBody).toString())?.[1];
            log("upstream-complete", { side, ms: interval.end, status: interval.status, sqlState });
          });
          reply.pipe(res);
        });
        outgoing.once("finish", () => {
          if (!interval) return;
          interval.start = performance.now();
          log("upstream-start", { side, ms: interval.start, creator: interval.creator, id: interval.id });
        });
        outgoing.once("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
        outgoing.end(body);
      };
      if (!inserting || barrierReleased) return forward();
      log("insert-at-barrier", { side });
      arrived.set(side, forward);
      if (arrived.size === 2) {
        barrierReleased = true;
        for (const start of arrived.values()) start();
      }
    });
  };
}

async function until<T>(description: string, check: () => Promise<T | undefined | false>, timeout = 25_000): Promise<T> {
  const deadline = Date.now() + timeout;
  do {
    const value = await check();
    if (value !== undefined && value !== false) return value;
    await wait(400);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}`);
}

type AX = { AXUniqueId?: string; AXLabel?: string; AXValue?: string; children?: AX[] };
async function ios(...args: string[]) {
  for (let attempt = 0; ; attempt++) {
    try { return await command(axe, [...args, "--udid", device]); }
    catch (error) {
      if (attempt >= 4 || !/Another AXe command|Timed out creating the simulator remote automation session/.test(String(error))) throw error;
      await wait(450);
    }
  }
}
const tap = (id: string, seconds = "12") => ios("tap", "--id", id, "--wait-timeout", seconds);
const label = (value: string) => ios("tap", "--label", value, "--wait-timeout", "12");
const sim = (...args: string[]) => command("xcrun", ["simctl", ...args]);
const shot = (name: string) => sim("io", device, "screenshot", resolve(run, name + ".png"));
const flatten = (row: AX): AX[] => [row, ...(row.children ?? []).flatMap(flatten)];
async function tree() {
  const raw = JSON.parse(await ios("describe-ui", "--minimal-keys"));
  return (Array.isArray(raw) ? raw : [raw]).flatMap(flatten);
}
const nativeText = (text: string) => until(text, async () => (await tree()).some(row => row.AXLabel?.includes(text) || row.AXValue?.includes(text)));
async function type(id: string, value: string) {
  await tap(id);
  await wait(450);
  for (const chunkSize of [6, 3, 1]) {
    await ios("key-combo", "--modifiers", "227", "--key", "4");
    await ios("key", "42");
    await wait(350);
    let length = 0;
    for (let attempt = 0; length < value.length && attempt < value.length + 6; attempt++) {
      const part = value.slice(length, length + chunkSize);
      await new Promise<void>((done, reject) => {
        const child = spawn(axe, ["type", "--layout", "us", "--udid", device, part], { stdio: "ignore" });
        child.once("error", reject);
        child.once("exit", code => code === 0 ? done() : reject(new Error(`AXe input failed for ${id}`)));
      });
      await wait(400);
      const typed = (await tree()).find(row => row.AXUniqueId === id)?.AXValue ?? "";
      if (id !== "login-password" && !value.startsWith(typed)) break;
      length = typed.length;
    }
    if (length === value.length) return;
  }
  throw new Error(`Native input could not be verified in ${id}`);
}

async function nativeForm(f: Awaited<ReturnType<typeof fixture>>) {
  await sim("terminate", device, "host.exp.Exponent").catch(() => {});
  await sim("openurl", device, "exp://127.0.0.1:8098?__expo_disable_onboarding=1&__expo_disable_fab=1&__expo_disable_auto_launch=1");
  await until("native sign-in form", async () => {
    const screen = await tree();
    if (screen.some(row => row.AXUniqueId === "login-email")) return true;
    if (screen.some(row => row.AXLabel === "Sign out")) await label("Sign out");
    return false;
  }, 100_000);
  await type("login-email", f.mobile.email);
  await type("login-password", f.mobile.password);
  await ios("key", "40");
  await nativeText(f.siteName);
  await tap("navigation-open");
  await tap("navigation-metric-accounts");
  await tap("register-add");
  await type("entry-field-description", f.mobile.description);
  await type("entry-field-amount", String(f.mobile.amount));
  await label("Done");
  await wait(450);
  await tap("choose-attachment");
  await wait(650);
  await tap("attachment-source-photos");
  const at = async (point: string): Promise<AX[]> => {
    const result = await ios("describe-ui", "--minimal-keys", "--point", point).catch(() => undefined);
    return result ? flatten(JSON.parse(result)) : [];
  };
  await until("native Photos picker", async () => (await at("245,100")).some(row => row.AXLabel?.includes("Collections")));
  const privateBanner = (await at("172,162")).some(row => row.AXLabel?.includes("Private Access"));
  await shot("native-photo-picker");
  await ios("tap", "-x", process.env.EXPENSE_QA_PHOTO_X ?? "65", "-y", process.env.EXPENSE_QA_PHOTO_Y ?? (privateBanner ? "368" : "210"));
  await until("bill selected on the real expense form", async () => (await tree()).some(row => row.AXUniqueId === "attachment-remove-bill"));
}

async function runTest() {
  const f = await fixture();
  const rows = async () => checked(await admin.from("account_entries").select("id,organization_id,project_id,record_date,entry_type,created_by,description,amount,photo")
    .eq("project_id", f.siteId).order("id"))!;
  log("fixture", { siteId: f.siteId, date, websiteCreator: f.web.id, mobileCreator: f.mobile.id, initialCount: (await rows()).length });
  assert.equal((await rows()).length, 0);
  await listen(57331, relay("website"));
  await listen(57332, relay("mobile"));
  const sessions = new MobileSessions(resolve(run, "sessions-" + f.siteId));
  const api = createMobileApi({ supabaseUrl: "http://127.0.0.1:57332", publishableKey, adminKey, sessions });
  let receivedSaves = 0;
  let registerReads = 0;
  let dropped = false;
  let nativeStatus: number | undefined;
  const recoveryReads: string[] = [];
  await listen(4796, (req, res) => {
    const url = new URL(req.url!, "http://127.0.0.1");
    if (url.pathname === "/v1/session" || url.pathname === "/v1/workspace") {
      res.once("finish", () => log("native-session-or-workspace", { route: url.pathname, method: req.method, status: res.statusCode }));
    }
    const expense = url.pathname === `/v1/sites/${f.siteId}/records/entry` && url.searchParams.get("metric") === "accounts";
    if (req.method === "GET" && url.pathname === `/v1/sites/${f.siteId}/records` && url.searchParams.get("view") === "history" &&
        url.searchParams.get("metric") === "accounts") {
      res.once("finish", () => { if (res.statusCode === 200) registerReads++; });
    }
    if (expense && req.method === "GET" && dropped && url.searchParams.has("id")) {
      recoveryReads.push(url.searchParams.get("id")!);
      log("native-read-after-drop", { id: recoveryReads.at(-1) });
    }
    if (expense && req.method === "PUT") {
      receivedSaves++;
      log("native-save", { attempt: receivedSaves });
      const end = res.end.bind(res);
      res.end = ((...args: Parameters<typeof end>) => {
        nativeStatus = res.statusCode;
        if (!dropped && res.statusCode === 200 && intervals.get("mobile")?.status === 201) {
          dropped = true;
          log("native-success-reply-suppressed", { httpStatus: res.statusCode });
          res.write("{", () => res.destroy());
          return res;
        }
        log("native-save-response", { httpStatus: res.statusCode });
        return end(...args);
      }) as typeof res.end;
    }
    api(req, res);
  });

  const fd = openSync(resolve(run, "next.log"), "a", 0o600);
  const next = spawn(process.execPath, [resolve(website, "node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "-p", "3016"],
    { cwd: resolve(run, "website"), stdio: ["ignore", fd, fd], env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_SUPABASE_URL: webRelay, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await until("Next.js login", () => fetch(app + "/login", { signal: AbortSignal.timeout(5000) }).then(response => response.ok).catch(() => false), 90_000);
    browser = await chromium.launch();
    const page = await browser.newPage();
    const openWebsite = async () => {
      await page.goto(app + "/login");
      await page.getByRole("textbox", { name: /Email Address/ }).fill(f.web.email);
      await page.locator('input[name="password"]').fill(f.web.password);
      await page.getByRole("button", { name: "Login", exact: true }).click();
      await expect(page).toHaveURL(/\/(?:dashboard|on-site)(?:\?|$)/, { timeout: 30_000 });
      await page.goto(app + "/accounts?period=All+time");
      await page.getByRole("button", { name: "Record expense", exact: true }).first().click();
      const form = page.getByRole("dialog", { name: "Record expense" });
      await form.getByLabel("Amount (₹)").fill(String(f.web.amount));
      await form.getByLabel("Description").fill(f.web.description);
      await form.getByLabel("Bill photo or PDF", { exact: true }).setInputFiles(bill);
      await expect(form.getByRole("button", { name: "Save expense" })).toBeEnabled({ timeout: 15_000 });
      return form;
    };
    const [form] = await Promise.all([openWebsite(), nativeForm(f)]);
    log("both-app-forms-ready");
    await Promise.all([form.getByRole("button", { name: "Save expense" }).click(), tap("entry-submit")]);
    await until("both upstream responses and the Mobile save result", async () => nativeStatus !== undefined && intervals.size === 2 &&
      [...intervals.values()].every(item => item.end));
    const w = intervals.get("website")!;
    const m = intervals.get("mobile")!;
    assert.equal(w.creator, f.web.id);
    assert.equal(m.creator, f.mobile.id);
    assert(w.session && m.session && w.session !== m.session);
    const overlapMs = Math.min(w.end!, m.end!) - Math.max(w.start, m.start);
    assert(w.start > 0 && m.start > 0 && overlapMs > 0, "Actual upstream request intervals did not overlap");
    log("overlap", { overlapMs, independentWriterSessions: 2, measurement: "relay HTTP request flush through full Supabase HTTP response" });
    const before = await rows();
    log("before-retry", { rowCount: before.length, mobileCommitted: before.some(row => row.id === m.id), rows: before });
    if (w.status !== 201 || m.status !== 201 || !dropped) {
      log("FAIL", { websiteStatus: w.status, mobileStatus: m.status, nativeApiStatus: nativeStatus,
        lostReplyInjected: dropped, rowCount: before.length, retriesAttempted: 0 });
      await Promise.allSettled([shot("mobile-save-failure"), page.screenshot({ path: resolve(run, "website-save-result.png") })]);
      process.exitCode = 1;
      return;
    }
    await expect(form).toBeHidden({ timeout: 15_000 });
    assert.equal(before.length, 2);
    assert(before.some(row => row.id === m.id && row.created_by === f.mobile.id));
    await nativeText("Tap Save to check and retry");
    await shot("mobile-before-retry");
    log("retry-from-same-mobile-form", { id: m.id });
    await tap("entry-submit");
    await nativeText("Entry saved.");
    await shot("mobile-retry-success");
    const after = await rows();
    log("after-retry", { rowCount: after.length, recoveryReads, additionalMobilePuts: receivedSaves - 1, rows: after });
    assert.deepEqual(after, before);
    assert.equal(new Set(after.map(row => row.id)).size, 2);
    assert(recoveryReads.includes(m.id));
    assert.equal(receivedSaves, 1);
    const bills = [];
    for (const [actor, interval] of [[f.web, w], [f.mobile, m]] as const) {
      const row = after.find(row => row.id === interval.id)!;
      assert.deepEqual([row.organization_id, row.project_id, row.record_date, row.entry_type, row.created_by, row.description, Number(row.amount)],
        [f.companyId, f.siteId, date, "expense", actor.id, actor.description, actor.amount]);
      assert(row.photo?.startsWith(`${f.companyId}/${f.siteId}/accounts/${row.id}/`));
      const file = checked(await admin.storage.from("constat-private-media").download(row.photo));
      assert(file);
      const contents = Buffer.from(await file.arrayBuffer());
      assert.equal(contents.subarray(0, 3).toString("hex"), "ffd8ff", "Stored bill must be a readable JPEG");
      bills.push({ expense: row.id, bytes: contents.length });
    }
    log("independent-bill-reads", { bills });
    await page.reload();
    for (const actor of [f.web, f.mobile]) {
      const row = page.locator(".daily-expenses-table tbody tr").filter({ hasText: actor.description });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(String(actor.amount));
      await expect(row.getByRole("button", { name: "Open bill" })).toBeVisible();
    }
    await page.screenshot({ path: resolve(run, "website-refreshed.png") });
    await tap("record-detail-close");
    const readsBeforeRefresh = registerReads;
    await ios("swipe", "--start-x", "191", "--start-y", "238", "--end-x", "191", "--end-y", "565", "--duration", "0.6");
    await until("fresh Mobile register response", async () => registerReads > readsBeforeRefresh);
    for (const actor of [f.web, f.mobile]) await nativeText(actor.description);
    const register = await tree();
    for (const [actor, interval] of [[f.web, w], [f.mobile, m]] as const) {
      const matches = register.filter(row => row.AXUniqueId === `register-row-${interval.id}`);
      assert.equal(matches.length, 1);
      const visible = flatten(matches[0]).map(row => `${row.AXLabel ?? ""} ${row.AXValue ?? ""}`).join(" ");
      assert(visible.includes(actor.description) && visible.includes(String(actor.amount)) && visible.includes("Receipt attached"));
    }
    await shot("mobile-refreshed");
    log("PASS", { websiteRows: 2, mobileRows: 2, addedByRetry: after.length - before.length });
  } finally {
    await browser?.close();
    next.kill("SIGTERM");
    for (const server of servers) { server.close(); server.closeAllConnections(); }
    sessions.close();
  }
}

runTest().catch(error => {
  log("stopped", { reason: String(error.message).replace(/[^\s'"<>]+@example\.test/g, "[synthetic email]"),
    savesDispatched: intervals.size });
  process.exitCode = 1;
});
