import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { dailyRecordHref } from "@/lib/daily-report-navigation";
import { shiftDay } from "@/lib/format";
import type { DailyActivity, MachineryDay, MachineryForm, MachineryRegister, MachinerySave, MetricGroup,
  PreviousClosing, RecordsDay, ReferenceRegister } from "../shared/contracts";
import { createMobileApi } from "./node-api";
import { localStack } from "./local-fixture";
import { makeMachineryFixture } from "./machinery-fixture";
import { qaJpeg } from "./qa-document";
import { MobileSessions } from "./sessions";

test("Machinery Usage and Diesel Log use the website's site data and permissions", { timeout: 120000 }, async t => {
  const stack = localStack();
  const fixture = await makeMachineryFixture(stack);
  const sessionDir = mkdtempSync(join(tmpdir(), "constat-machinery-"));
  const sessions = new MobileSessions(sessionDir);
  const api = createMobileApi({ ...stack, sessions });
  const server = createServer((request, response) => {
    if (request.headers["x-qa-drop-response"] === "yes") {
      // Drop only the HTTP reply, after the actual Supabase write has returned.
      response.end = (() => response.destroy()) as typeof response.end;
    }
    api(request, response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    const closed = once(server, "close");
    server.close();
    await closed;
    sessions.close();
    rmSync(sessionDir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const { north, south, history, date, hours, kilometres, fieldId, configuredMachine } = fixture;
  const usage = "machinery-usage";
  const diesel = "diesel";

  async function request<T>(path: string, token?: string, method = "GET", body?: unknown, dropReply = false) {
    const response = await fetch(base + path, { method, headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(dropReply ? { "X-QA-Drop-Response": "yes" } : {}),
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json() as T };
  }
  async function get<T>(path: string, token: string) {
    const result = await request<T>(path, token);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data;
  }
  const login = async ({ email, password }: { email: string; password: string }) => {
    const result = await request<{ token: string }>("/v1/session", undefined, "POST", { email, password });
    assert.equal(result.status, 201);
    return result.data.token;
  };
  const [employee, coAdmin, owner] = await Promise.all([login(fixture.employee), login(fixture.coAdmin), login(fixture.owner)]);
  const resource = (site: string, action: string) => "/v1/sites/" + site + "/" + action;
  const day = (site: string, register: MachineryRegister, on = date) => resource(site, register + "?date=" + on);
  const entry = (site: string, register: MachineryRegister, id?: string, on = date) =>
    resource(site, register + "/entry?date=" + on + (id ? "&id=" + id : ""));
  const form = (site: string, register: MachineryRegister, id?: string, token = employee) =>
    get<MachineryForm>(entry(site, register, id), token);
  const input = (draft: MachineryForm, values: Record<string, string>): MachinerySave => ({
    id: draft.id, revision: draft.revision, version: draft.definition.version, values: { ...draft.values, ...values },
  });
  const previous = (site: string, machine: string, unit: string, on = date) => resource(site,
    "machinery-usage/previous-closing?date=" + on + "&machine=" + machine + "&unit=" + unit);
  const put = (site: string, register: MachineryRegister, payload: MachinerySave, token = employee, dropReply = false, on = date) =>
    request<{ id: string; date: string; field?: string }>(entry(site, register, undefined, on), token, "PUT", payload, dropReply);
  const onSite = (site: string, on = date) => resource(site, "on-site?date=" + on);
  let hourlyId: string, fuelId: string;

  await t.test("scoped picker and prior reading without Machines access", async () => {
    const groups = await get<MetricGroup[]>(resource(north, "metrics"), employee);
    assert.deepEqual(groups.flatMap(group => group.metrics.map(metric => metric.screen)).sort(), ["attendance", diesel, usage].sort());
    assert.equal((await request(resource(north, "references?metric=machinery"), employee)).status, 403);
    assert.equal((await request(resource(north, "references?metric=machinery"), owner, "PUT", {})).status, 404);
    const register = (id: string) => resource(id, "reference-register?metric=machinery");
    assert.equal((await request(register(north), employee)).status, 403);
    assert.equal((await request(register(fixture.otherCompanySite), owner)).status, 403);
    assert.equal((await request(register(north), owner, "PUT", {})).status, 404);
    const [machines] = (await get<ReferenceRegister>(register(north), owner)).sections;
    assert.deepEqual(machines.columns.map(column => column.label), ["Machine", "Machine type", "Identification", "Meter unit", "Status"]);
    assert.ok(machines.records.some(row => row.id === hours && row.cells.type === "Excavator" &&
      row.cells.meterUnit === "Hours" && row.cells.status === "Active"));
    const draft = await form(north, usage);
    assert.deepEqual(draft.machines.map(machine => [machine.name, machine.type, machine.meterUnit]),
      [["QA Excavator", "Excavator", "Hours"], ["QA Site Tractor", "Tractor", "Kilometres"]]);
    assert.equal(draft.values.opening, "");
    assert.equal(draft.values.closing, "");
    assert.deepEqual(await get<PreviousClosing>(previous(north, hours, "Hours"), employee),
      { date: fixture.previousDay, unit: "Hours", closing: 98 });
    assert.equal(await get<PreviousClosing>(previous(north, hours, "Kilometres"), employee), null);
    assert.equal(await get<PreviousClosing>(previous(north, hours, "Hours", fixture.previousDay), employee), null);
    assert.deepEqual((await get<MachineryDay>(day(south, usage), employee)).records.map(row => row.name), ["QA South Mixer"]);
    assert.equal(await get<PreviousClosing>(previous(south, hours, "Hours"), employee), null);
    assert.equal((await request(day(north, usage), coAdmin)).status, 403);
    assert.equal((await request(previous(north, hours, "Hours"), coAdmin)).status, 403);
    assert.equal((await get<MachineryDay>(day(north, diesel), coAdmin)).canAdd, false);
    assert.equal((await request(day(fixture.unassigned, diesel), employee)).status, 403);
    assert.equal((await request(day(fixture.otherCompanySite, diesel), owner)).status, 403);
  });

  await t.test("validates meter readings, separates h and km, and retries a lost response exactly once", async () => {
    const draft = await form(north, usage);
    const broken = await put(north, usage, input(draft, { machineId: hours, opening: "100", closing: "99" }));
    assert.equal(broken.status, 400, JSON.stringify(broken.data));
    assert.equal(broken.data.field, "closing");
    assert.equal((await get<MachineryDay>(day(north, usage), employee)).records.length, 0);
    const hourly = input(draft, { machineId: hours, opening: "100", closing: "108" });
    const jpeg = Buffer.from(qaJpeg, "base64");
    const closingJpeg = Buffer.concat([jpeg.subarray(0, -2), Buffer.from([0xff, 0xfe, 0, 3, 65]), jpeg.subarray(-2)]).toString("base64");
    hourly.attachments = [
      { id: randomUUID(), slot: "openingPhoto", caption: "Opening meter photo", mime: "image/jpeg", base64: qaJpeg },
      { id: randomUUID(), slot: "closingPhoto", caption: "Closing meter photo", mime: "image/jpeg", base64: closingJpeg },
    ];
    hourlyId = hourly.id;
    await assert.rejects(put(north, usage, hourly, employee, true), /fetch failed/);
    const results = await Promise.all([put(north, usage, hourly), put(north, usage, hourly)]);
    assert.deepEqual(results.map(result => result.status), [200, 200]);
    assert.deepEqual(results.map(result => result.data.id), [hourlyId, hourlyId]);
    const saved = await form(north, usage, hourlyId);
    assert.deepEqual(saved.previousClosing, { date: fixture.previousDay, unit: "Hours", closing: 98 });
    assert.deepEqual(saved.photoSlots?.map(slot => slot.id), ["openingPhoto", "closingPhoto"]);
    assert.deepEqual(saved.attachments?.map(photo => photo.slot), ["openingPhoto", "closingPhoto"]);
    for (const [index, photo] of saved.attachments!.entries()) {
      const media = (site: string, id = hourlyId) => resource(site, `${usage}/media?date=${date}&id=${id}&attachment=${photo.id}`);
      assert.equal((await get<{ base64: string }>(media(north), employee)).base64, [qaJpeg, closingJpeg][index]);
      assert.equal((await request(media(north), coAdmin)).status, 403);
      assert.equal((await request(media(south), employee)).status, 404);
    }
    assert.equal((await put(north, usage, input(await form(north, usage), hourly.values))).status, 409);
    const km = input(await form(north, usage), { machineId: kilometres, opening: "1200", closing: "1320" });
    const kmSave = await put(north, usage, km);
    assert.equal(kmSave.status, 200, JSON.stringify(kmSave.data));
    const hourlyPhoto = saved.attachments![0];
    assert.equal((await request(resource(north, `${usage}/media?date=${date}&id=${km.id}&attachment=${hourlyPhoto.id}`), employee)).status, 404);
    assert.deepEqual((await form(north, usage, km.id)).attachments, []);
    const daily = (await get<DailyActivity>(onSite(north), employee)).machinery;
    assert.deepEqual(daily?.rows.map(row => [row.name, row.quantity, row.unit, row.type]).sort(),
      [["QA Excavator", 8, "h", "Excavator"], ["QA Site Tractor", 120, "km", "Tractor"]]);
    const priorActivity = await get<DailyActivity>(onSite(north, fixture.previousDay), employee);
    assert.equal(priorActivity.machinery?.rows.length, 1);
    assert.equal(priorActivity.machinery?.rows[0].quantity, 8);
    assert.equal((await request(entry(south, usage, hourlyId), employee)).status, 404);
    assert.deepEqual((await get<MachineryDay>(day(south, usage), employee)).records.map(row => row.name), ["QA South Mixer"]);
  });

  await t.test("diesel amounts, historical versions, renamed machines and corrections persist", async () => {
    const draft = await form(north, diesel);
    assert.ok(draft.definition.fields.some(field => field.id === fieldId && field.name === "Fuel slip"));
    assert.deepEqual(draft.photoSlots?.map(slot => slot.id), ["photo", "billPhoto"]);
    const failed = await put(north, diesel, input(draft, { machineId: hours, litres: "57", costPerLitre: "-1", meterReading: "108" }));
    assert.equal(failed.status, 400);
    assert.equal(failed.data.field, "costPerLitre");
    const fill = input(draft, { machineId: hours, litres: "57", costPerLitre: "103", meterReading: "108",
      notes: "Local machinery QA", [fieldId]: "QA-102" });
    fill.attachments = [
      { id: randomUUID(), slot: "photo", mime: "image/jpeg", caption: "Meter photo", base64: qaJpeg },
      { id: randomUUID(), slot: "billPhoto", mime: "image/jpeg", caption: "Diesel bill photo", base64: qaJpeg },
    ];
    fuelId = fill.id;
    // Parallel sends of the same draft reconcile the single primary key.
    const saves = await Promise.all([put(north, diesel, fill), put(north, diesel, fill)]);
    assert.deepEqual(saves.map(result => result.status), [200, 200], JSON.stringify(saves));
    const raw = await fixture.ownerClient.from("diesel_logs").select("litres,cost_per_litre,total_amount,meter_unit")
      .eq("project_id", north).eq("id", fuelId).single();
    assert.equal(raw.error, null);
    assert.deepEqual(raw.data, { litres: 57, cost_per_litre: 103, total_amount: 5871, meter_unit: "Hours" });
    const rename = await fixture.ownerClient.from("machines").update({ name: "QA Excavator renamed", meter_unit: "Kilometres" })
      .eq("project_id", north).eq("id", hours).select("id").single();
    assert.equal(rename.error, null);
    const definitionChange = await fixture.ownerClient.from("project_tracking_workspaces").update({
      default_metric_overrides: [{ ...fixture.override, parameters: fixture.override.parameters.map(field =>
        field.id === fieldId ? { ...field, name: "Vendor fuel slip" } : field) }],
    }).eq("project_id", north).select("id").single();
    assert.equal(definitionChange.error, null);
    const usageDetails = await form(north, usage, hourlyId);
    assert.equal(usageDetails.record?.name, "QA Excavator renamed");
    assert.equal(usageDetails.record?.recordedName, "QA Excavator");
    assert.equal(usageDetails.record?.unit, "h");
    assert.deepEqual(usageDetails.details.filter(item => /^(opening|closing)$/.test(item.field.id))
      .map(item => [item.field.unit, item.value]), [["h", "100"], ["h", "108"]]);
    assert.equal(usageDetails.canEdit, true);
    const correction = input(usageDetails, { closing: "110" });
    await assert.rejects(put(north, usage, correction, employee, true), /fetch failed/);
    const retry = await put(north, usage, correction);
    assert.equal(retry.status, 200, JSON.stringify(retry.data));
    assert.equal((await put(north, usage, { ...correction, values: { ...correction.values, closing: "112" } })).status, 409);
    const usageCorrected = await form(north, usage, hourlyId);
    assert.deepEqual(usageCorrected.attachments, usageDetails.attachments);
    assert.equal(usageCorrected.record?.unit, "h");
    assert.equal(usageCorrected.record?.quantity, 10);
    assert.equal(usageCorrected.record?.recordedName, "QA Excavator");
    const reopened = await form(north, diesel, fuelId);
    assert.deepEqual(reopened.attachments?.map(photo => photo.slot), ["photo", "billPhoto"]);
    for (const photo of reopened.attachments!) {
      const media = (site: string) => resource(site, `diesel/media?date=${date}&id=${fuelId}&attachment=${photo.id}`);
      assert.equal((await get<{ base64: string }>(media(north), employee)).base64, qaJpeg);
      assert.equal((await get<{ base64: string }>(media(north), coAdmin)).base64, qaJpeg);
      assert.equal((await request(media(south), employee)).status, 404);
      assert.equal((await request(media(fixture.unassigned), employee)).status, 403);
    }
    assert.equal(reopened.savedUnit, "Hours");
    assert.equal(reopened.values[fieldId], "QA-102");
    assert.equal(reopened.definition.fields.find(field => field.id === fieldId)?.name, "Fuel slip");
    assert.equal((await form(north, diesel)).definition.fields.find(field => field.id === fieldId)?.name, "Vendor fuel slip");
    assert.equal((await put(north, diesel, input(reopened, { litres: "58" }), employee, false, shiftDay(date, -1))).status, 403);
    const corrected = input(reopened, { litres: "58", meterReading: "132.0000005" });
    await assert.rejects(put(north, diesel, corrected, employee, true), /fetch failed/);
    assert.equal((await put(north, diesel, corrected)).status, 200);
    assert.equal((await put(north, diesel, input(reopened, { litres: "59" }))).status, 409);
    const final = await form(north, diesel, fuelId);
    assert.equal(final.record?.amount, 5974);
    assert.equal(final.record?.quantity, 58);
    assert.equal(final.values.meterReading, "132.000001");
    assert.equal(final.savedUnit, "Hours");
    assert.equal(final.values.notes, "Local machinery QA");
    assert.deepEqual(final.attachments, reopened.attachments);
    assert.equal((await form(north, diesel, fuelId, coAdmin)).canEdit, false);
    assert.equal((await put(north, diesel, corrected, coAdmin)).status, 403);
  });

  await t.test("removing a closing photo preserves the historical opening photo", async () => {
    const loaded = await form(north, usage, hourlyId);
    const retained = loaded.attachments!.find(photo => photo.slot === "openingPhoto")!;
    const removed = loaded.attachments!.find(photo => photo.slot === "closingPhoto")!;
    const change = input(loaded, {});
    change.attachments = [retained];
    assert.equal((await put(north, usage, change)).status, 200);
    assert.deepEqual((await form(north, usage, hourlyId)).attachments, [retained]);
    const url = (id: string) => resource(north, `${usage}/media?date=${date}&id=${hourlyId}&attachment=${id}`);
    assert.equal((await request(url(removed.id), employee)).status, 404);
    assert.equal((await request(url(retained.id), employee)).status, 200);
  });

  await t.test("configured diesel works with a versioned machine, preserves zero and denies read-only saves", async () => {
    const draft = await form(south, diesel, undefined, owner);
    assert.deepEqual(draft.machines.map(row => row.id), [configuredMachine]);
    const zero = input(draft, { machineId: configuredMachine, litres: "2.5", costPerLitre: "0", meterReading: "12",
      [fieldId]: "QA-SOUTH", notes: "Configured QA" });
    assert.equal((await put(south, diesel, zero)).status, 403);
    assert.equal((await put(south, diesel, zero, owner)).status, 200);
    const loaded = await form(south, diesel, zero.id);
    assert.equal(loaded.canEdit, false);
    assert.equal(loaded.record?.amount, 0);
    assert.equal(loaded.values[fieldId], "QA-SOUTH");
    const persisted = await fixture.ownerClient.from("default_tracking_entries").select("meter_unit").eq("id", zero.id).single();
    assert.equal(persisted.data?.meter_unit, null);
    assert.equal((await form(south, diesel, zero.id, owner)).canEdit, true);
    assert.equal((await request(entry(south, diesel), employee)).status, 403);
    for (const register of [usage, diesel] as const) {
      assert.equal((await get<MachineryDay>(day(history, register), owner)).canAdd, false);
      assert.equal((await put(history, register, zero, owner)).status, 403);
      assert.equal((await request(day(north, register, shiftDay(date, 1)), employee)).status, 400);
    }
    const crossSite = input(await form(north, diesel), { machineId: configuredMachine, litres: "5", costPerLitre: "20", meterReading: "1" });
    assert.equal((await put(north, diesel, crossSite)).status, 400);
  });

  await t.test("paid history is readable after expiry and even Super Admin cannot write", async () => {
    const mode = await fixture.ownerClient.rpc("billing_runtime_mode");
    assert.equal(mode.data, "test");
    const expiredSite = randomUUID();
    const site = await fixture.admin.from("projects").insert({
      id: expiredSite, organization_id: fixture.companyId, created_by: fixture.owner.id, name: "Mobile Machinery QA Expiry",
      site_name: "Mobile Machinery QA Expiry", location: "Local QA", start_date: date, requires_payment: true,
    });
    assert.equal(site.error, null);
    const tag = "MobileExpiry" + expiredSite.replaceAll("-", "");
    const localSql = (sql: string) => execFileSync("docker", ["exec", "-i", stack.container, "psql",
      "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres",
      "-v", "site=" + expiredSite, "-v", "company=" + fixture.companyId, "-v", "owner=" + fixture.owner.id,
      "-v", "tag=" + tag], { input: sql, stdio: ["pipe", "ignore", "pipe"] });
    // Synthetic ledger for this new site on the verified local Docker stack.
    // The public access RPC and operational triggers use the real paid-period checks.
    localSql(`
        begin;
        insert into public.razorpay_test_subscriptions (id, organization_id, created_by, project_ids, plan_id, quantity,
          expected_amount_paise, subscription_id, linked_at)
        values (:'site', :'company', :'owner', array[:'site'::uuid], 'plan_MobileQA', 1, 299900, 'sub_' || :'tag', now());
        insert into public.razorpay_test_subscription_sites (link_id, organization_id, project_id)
        values (:'site', :'company', :'site');
        insert into public.razorpay_test_webhook_events (event_id, body_sha256, event_kind, occurred_at, result, link_id)
        values (:'tag', repeat('b', 64), 'subscription.charged', now() - interval '1 day', 'verified', :'site');
        insert into public.razorpay_test_charges (payment_id, invoice_id, link_id, first_event_id, amount_paise, period_start, period_end)
        values ('pay_' || :'tag', 'inv_' || :'tag', :'site', :'tag', 299900, now() - interval '1 day', now() + interval '29 days');
        insert into public.razorpay_test_entitlement_periods (payment_id, link_id, organization_id, period_start, period_end,
          subscription_status, checked_at)
        select payment_id, link_id, :'company', period_start, period_end, 'active', now()
        from public.razorpay_test_charges where payment_id = 'pay_' || :'tag';
        commit;
      `);
    const machine = await fixture.ownerClient.from("machines").insert({
      organization_id: fixture.companyId, project_id: expiredSite, name: "QA expired-site excavator", type: "Excavator",
      meter_unit: "Hours",
    }).select("id").single();
    assert.equal(machine.error, null);
    const draft = await form(expiredSite, diesel, undefined, owner);
    const fill = input(draft, { machineId: machine.data!.id, litres: "10", costPerLitre: "100", meterReading: "42" });
    assert.equal((await put(expiredSite, diesel, fill, owner)).status, 200);
    localSql(`
      begin;
      update public.razorpay_test_charges
        set period_start = now() - interval '32 days', period_end = now() - interval '2 days'
        where payment_id = 'pay_' || :'tag' and link_id = :'site';
      update public.razorpay_test_entitlement_periods
        set period_start = now() - interval '32 days', period_end = now() - interval '2 days', subscription_status = 'expired'
        where payment_id = 'pay_' || :'tag' and link_id = :'site' and organization_id = :'company';
      commit;
    `);
    const locked = await form(expiredSite, diesel, fill.id, owner);
    assert.equal(locked.record?.amount, 1000);
    assert.equal(locked.canEdit, false);
    assert.match(locked.notice ?? "", /site is read-only/);
    assert.equal((await put(expiredSite, diesel, input(locked, { litres: "11" }), owner)).status, 403);
    assert.equal((await get<MachineryDay>(day(expiredSite, usage), owner)).canAdd, false);
    assert.equal((await put(expiredSite, usage, fill, owner)).status, 403);
    const records = resource(expiredSite, "records?metric=issues&date=" + date);
    const issueEntry = resource(expiredSite, "records/entry?metric=issues&date=" + date);
    assert.equal((await get<RecordsDay>(records, owner)).canAdd, false);
    assert.equal((await request(issueEntry, owner, "PUT", { ...fill, values: { title: "Denied after expiry" } })).status, 403);
  });

  if (process.env.MOBILE_QA_WEB_URL) await t.test("the local website displays the same usage and diesel records", async () => {
    const web = new URL(process.env.MOBILE_QA_WEB_URL!);
    assert.equal(web.protocol, "http:");
    assert.ok(["localhost", "127.0.0.1"].includes(web.hostname));
    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
      await page.goto(new URL("/login", web).href);
      await page.getByRole("textbox", { name: /Email Address/ }).fill(fixture.employee.email);
      await page.locator('input[name="password"]').fill(fixture.employee.password);
      await page.getByRole("button", { name: "Login", exact: true }).click();
      await page.waitForURL(/\/on-site/);
      await page.goto(new URL(dailyRecordHref("/daily-machinery-usage", north, date), web).href);
      await page.getByRole("row").filter({ hasText: "QA Excavator" }).getByText("h", { exact: true }).waitFor();
      await page.getByRole("row").filter({ hasText: "QA Site Tractor" }).getByText("120", { exact: true }).waitFor();
      await page.getByRole("row").filter({ hasText: "QA Site Tractor" }).getByText("km", { exact: true }).waitFor();
      await page.goto(new URL(dailyRecordHref("/diesel", north, date), web).href);
      await page.getByText("₹5,974", { exact: true }).waitFor();
      await page.getByRole("row").filter({ hasText: "₹5,974" }).getByText("58", { exact: true }).waitFor();
    } finally {
      await browser.close();
    }
  });
});
