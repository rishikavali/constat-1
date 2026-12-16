import assert from "node:assert/strict";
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
import { WORK_QUANTITY, WORK_REMARKS } from "@/lib/work-sheet";
import { WHOLE_WORK_SHEET } from "@/lib/whole-work-sheet-access";
import type { AttachmentDraft, AttendanceDay, DailyActivity, EntryForm, EntrySave, JournalPage, MachineryDay, MetricGroup,
  QuickRecordChoices, RecordsDay, ReferenceRegister, SiteAccess, Workspace } from "../shared/contracts";
import { createMobileApi } from "./node-api";
import { localStack } from "./local-fixture";
import { billPdf, qaJpeg as jpeg } from "./qa-document";
import { makeRecordingFixture } from "./recording-fixture";
import { MobileSessions } from "./sessions";

test("day recording preserves operational rules, history and permissions", { timeout: 120000 }, async t => {
  const stack = localStack();
  const fixture = await makeRecordingFixture(stack);
  const sessionDir = mkdtempSync(join(tmpdir(), "constat-recording-"));
  const sessions = new MobileSessions(sessionDir);
  const api = createMobileApi({ ...stack, sessions });
  const server = createServer((request, response) => {
    if (request.headers["x-qa-drop-response"] === "yes") response.end = (() => response.destroy()) as typeof response.end;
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
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const { north, south, date, workItem, ownerClient, customActivity, customMaterial, inspectionChoice, activityFields } = fixture;
  const work = "custom:" + workItem, activity = "custom:" + customActivity, material = "custom:" + customMaterial;
  async function request<T>(path: string, token?: string, method = "GET", body?: unknown, lost = false) {
    const response = await fetch(origin + path, { method, headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(lost ? { "X-QA-Drop-Response": "yes" } : {}),
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json() as T };
  }
  async function login({ email, password }: { email: string; password: string }) {
    const result = await request<{ token: string }>("/v1/session", undefined, "POST", { email, password });
    assert.equal(result.status, 201);
    return result.data.token;
  }
  const [employee, admin, coAdmin] = await Promise.all([login(fixture.employee), login(fixture.owner), login(fixture.coAdmin)]);
  const sitePath = (site: string, path: string) => "/v1/sites/" + site + "/" + path;
  const route = (metric: string, site = north, sub = "", id?: string, day = date) => sitePath(site, "records" + sub) +
    "?date=" + day + "&metric=" + encodeURIComponent(metric) + (id ? "&id=" + id : "");
  async function get<T>(path: string, token = employee) {
    const result = await request<T>(path, token);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data;
  }
  const form = (metric: string, id?: string, token = employee, site = north) => get<EntryForm>(route(metric, site, "/entry", id), token);
  const list = (metric: string, site = north) => get<RecordsDay>(route(metric, site));
  function payload(form: EntryForm, values: Record<string, string>, attachments?: AttachmentDraft[]): EntrySave {
    return { id: form.id, version: form.definition.version, revision: form.revision, values: { ...form.values, ...values }, attachments };
  }
  const put = (metric: string, input: EntrySave, token = employee, site = north, lost = false, day = date) =>
    request<{ id: string; field?: string }>(route(metric, site, "/entry", undefined, day), token, "PUT", input, lost);
  async function enter(metric: string, fields: Record<string, string>, attachments?: AttachmentDraft[]) {
    const draft = payload(await form(metric), fields, attachments);
    const saved = await put(metric, draft);
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    return draft.id;
  }
  let expenseId = "", diaryId = "", issueId = "", workId = "", inspectionId = "";

  await t.test("default and custom Materials enforce separate units and stock on insert and correction", async () => {
    const stock = await form("steel");
    assert.deepEqual(stock.stock, { unit: "tonnes", available: 0 });
    const tooMuch = await put("steel", payload(stock, { type: "Consumed", quantity: "1" }));
    assert.equal(tooMuch.status, 400);
    assert.equal(tooMuch.data.field, "quantity");
    assert.equal((await put("steel", payload(stock, { type: "Received", quantity: "12", supplier: "QA supplier" }))).status, 200);
    await enter("steel", { type: "Consumed", quantity: "4" });
    const saved = await form("steel", stock.id);
    assert.equal(saved.values.supplier, "QA supplier");
    assert.equal((await put("steel", payload(saved, { quantity: "3" }))).status, 400);
    assert.equal((await put("steel", payload(saved, { quantity: "11" }))).status, 200);
    assert.deepEqual((await list("steel")).records.map(item => item.value).sort(), ["11 tonnes", "4 tonnes"]);
    assert.equal((await form("cement")).stock?.unit, "sacks");
    assert.deepEqual((await list("steel")).columns.map(column => column.label), ["Date", "Type", "Quantity", "Unit"]);
    assert.ok((await list("steel")).records.some(row => row.cells.type === "Consumed" && row.cells.quantity === "4" && row.cells.unit === "tonnes"));

    const configured = await enter("cement", { type: "Received", quantity: "5" });
    assert.equal((await form("cement", configured)).definition.fields.find(field => field.id === "quantity")?.unit, "sacks");
    const fastenersId = await enter(material, { type: "Received", quantity: "7", supplier: "QA supplier",
      reference: "QA delivery reference", notes: "These notes do not identify the supplier" });
    assert.equal((await put(material, payload(await form(material), { type: "Consumed", quantity: "10" }))).status, 400);
    await enter(material, { type: "Consumed", quantity: "2" });
    assert.deepEqual((await list(material)).records.map(item => item.value).sort(), ["2 pcs", "7 pcs"]);
    const fastenersHistory = await get<RecordsDay>(route(material) + "&view=history");
    const receipt = fastenersHistory.records.find(row => row.id === fastenersId);
    assert.deepEqual([receipt?.title, receipt?.detail, receipt?.value], ["Received", "QA supplier", "7 pcs"]);
  });

  await t.test("expense bills and diary photos stay private and retry after a lost reply", async () => {
    const draft = await form("accounts");
    const expense = { amount: "1250.50", description: "QA fuel delivery expense" };
    const file = billPdf();
    const bill: AttachmentDraft = { id: randomUUID(), caption: "Expense bill", mime: "application/pdf", base64: file };
    assert.equal((await put("accounts", payload(draft, expense))).status, 400);
    assert.equal((await put("accounts", payload(draft, expense, []))).status, 400);
    const input = payload(draft, expense, [bill]);
    await assert.rejects(put("accounts", input, employee, north, true), /fetch failed/);
    assert.equal((await put("accounts", input)).status, 200);
    assert.equal((await list("accounts")).records.length, 1);
    expenseId = draft.id;
    const reopened = await form("accounts", expenseId);
    assert.equal(reopened.attachments[0].mime, "application/pdf");
    const url = route("accounts", north, "/media", expenseId) + "&attachment=" + reopened.attachments[0].id;
    assert.deepEqual(await get(url), { mime: "application/pdf", base64: file });
    assert.equal((await request(url, coAdmin)).status, 403);
    assert.equal((await request(route("accounts", south, "/media", expenseId) + "&attachment=" + expenseId, employee)).status, 404);
    assert.equal((await put("accounts", payload(reopened, { amount: "1325" }, reopened.attachments))).status, 200);
    assert.equal((await put("accounts", payload(reopened, { amount: "1450" }, reopened.attachments))).status, 409);
    const savedBill = await form("accounts", expenseId);
    assert.equal((await put("accounts", payload(savedBill, {}, []), coAdmin)).status, 403);
    // Leaving an edited form without saving must keep the persisted bill.
    assert.equal((await form("accounts", expenseId)).attachments[0].id, savedBill.attachments[0].id);
    const removal = payload(savedBill, {}, []);
    await assert.rejects(put("accounts", removal, employee, north, true), /fetch failed/);
    assert.equal((await put("accounts", removal)).status, 200);
    assert.deepEqual((await form("accounts", expenseId)).attachments, []);
    assert.equal((await request(url, employee)).status, 404);
    assert.equal((await list("accounts")).records.length, 1);
    const replacement: AttachmentDraft = { id: randomUUID(), caption: "Replacement bill", mime: "application/pdf", base64: file };
    assert.equal((await put("accounts", payload(await form("accounts", expenseId), {}, [replacement]))).status, 200);
    const replaced = await form("accounts", expenseId);
    assert.equal(replaced.attachments[0].id, expenseId);
    assert.deepEqual(await get(route("accounts", north, "/media", expenseId) + "&attachment=" + expenseId),
      { mime: "application/pdf", base64: file });

    const photo: AttachmentDraft = { id: randomUUID(), mime: "image/jpeg", caption: "QA concrete", base64: jpeg };
    diaryId = await enter("daily-work-notes", { works: "QA diary placement", remarks: "Initial QA note" }, [photo]);
    const diary = await form("daily-work-notes", diaryId);
    assert.deepEqual(diary.attachments, [{ id: photo.id, mime: "image/jpeg", caption: "QA concrete" }]);
    const photoUrl = route("daily-work-notes", north, "/media", diaryId) + "&attachment=" + photo.id;
    assert.deepEqual(await get(photoUrl), { mime: "image/jpeg", base64: jpeg });
    assert.equal((await request(photoUrl, coAdmin)).status, 403);
    assert.equal((await put("daily-work-notes", payload(diary, { remarks: "Corrected diary note" }, diary.attachments))).status, 200);
    const duplicateDay = payload(await form("daily-work-notes"), { works: "Another note for the same day" });
    assert.equal((await put("daily-work-notes", duplicateDay)).status, 409);
    const diaryDay = await list("daily-work-notes");
    assert.equal(diaryDay.canAdd, false);
    assert.deepEqual(diaryDay.records.map(row => row.id), [diaryId]);
    assert.equal((await form("daily-work-notes", diaryId)).values.remarks, "Corrected diary note");
  });

  await t.test("labour zones derive totals, preserve historical entries and survive legacy edits", async () => {
    const zones = [{ description: "Blasting team", count: 5 }, { description: "Centering team", count: 10 }];
    const create = await form("labour");
    const entry = { ...payload(create, { count: "99", notes: "Two crews" }), labourZones: zones };
    assert.equal((await put("labour", { ...entry, labourZones: [{ description: "", count: -1 }] })).status, 400);
    assert.equal((await put("labour", entry)).status, 200);
    assert.equal((await put("labour", entry)).status, 200);
    const saved = await form("labour", create.id);
    assert.equal(saved.values.count, "15");
    assert.deepEqual(saved.labourZones, zones);
    assert.equal((await put("labour", payload(saved, { count: "77", notes: "Legacy correction" }))).status, 200);
    const edited = await form("labour", create.id);
    assert.equal(edited.values.notes, "Legacy correction");
    assert.equal(edited.values.count, "15");
    assert.deepEqual(edited.labourZones, zones);
    assert.equal((await list("labour")).records.length, 1);
    const direct = await ownerClient.from("labour_attendance").update({ labour_count: 88 }).eq("id", create.id).select("labour_count,labour_zones").single();
    assert.equal(direct.error, null);
    assert.equal(direct.data?.labour_count, 15);
    assert.deepEqual(direct.data?.labour_zones, zones);

    const olderDate = shiftDay(date, -2);
    const earlier = await ownerClient.from("labour_attendance").insert({
      project_id: north, organization_id: fixture.companyId, record_date: olderDate, labour_count: 9,
    }).select("id").single();
    assert.equal(earlier.error, null);
    const historical = await get<EntryForm>(route("labour", north, "/entry", earlier.data!.id, olderDate), admin);
    assert.equal(historical.values.count, "9");
    assert.equal(historical.labourZones, null);
  });

  await t.test("Work Sheet quantities, store usage and issue follow-up use their current permissions", async () => {
    const sheet = await list("work-log");
    assert.equal(sheet.workItems?.[0].id, work);
    assert.equal(sheet.workItems?.[0].detail, "m³");
    const create = await form(work);
    assert.equal(create.definition.fields.find(field => field.id === WORK_QUANTITY)?.unit, "m³");
    assert.equal((await put(work, payload(create, { [WORK_QUANTITY]: "-1" }))).status, 400);
    workId = await enter(work, { [WORK_QUANTITY]: "12", [WORK_REMARKS]: "QA trench" });
    const workRecord = await form(work, workId);
    assert.equal(workRecord.individualValue, undefined);
    assert.doesNotMatch(JSON.stringify(workRecord), /48731|584772/);
    assert.deepEqual((await form(work, workId, admin)).individualValue, { rate: 48731, value: 584772, unit: "m³" });
    assert.equal((await put(work, payload(workRecord, { [WORK_QUANTITY]: "13" }))).status, 200);

    const workRegister = await list("work-log");
    assert.ok(workRegister.records.some(row => row.id === workId && row.cells.quantity === "13" && row.cells.unit === "m³"));
    assert.doesNotMatch(JSON.stringify(workRegister), /48731|633503/);

    const store = await form("stores");
    assert.deepEqual(store.definition.fields.find(field => field.id === "storeItemId")?.options?.map(option => option.id), [fixture.northStore]);
    assert.equal((await put("stores", payload(store, { storeItemId: fixture.southStore, used: "Yes" }))).status, 400);
    assert.equal((await put("stores", payload(store, { storeItemId: fixture.northStore, used: "Yes" }))).status, 200);
    const duplicate = payload(await form("stores"), { storeItemId: fixture.northStore, used: "Yes" });
    assert.equal((await put("stores", duplicate)).status, 409);
    const usage = await form("stores", store.id);
    assert.equal(usage.allowDateChange, false);
    assert.equal(usage.definition.fields.find(field => field.id === "storeItemId")?.locked, true);
    assert.equal((await put("stores", payload(usage, { used: "No" }))).status, 200);
    assert.deepEqual((await list("stores")).records.map(row => [row.id, row.value]), [[store.id, "Not used"]]);
    assert.deepEqual((await list("stores", south)).records.map(row => row.title), ["QA South Ladder"]);
    const issue = await form("issues");
    const assignee = issue.definition.fields.find(field => field.id === "assignedTo")?.options?.find(option => option.id === fixture.employee.id);
    assert.ok(assignee);
    const fields = { title: "QA access barrier", description: "Check staged barrier", assignedTo: assignee.id,
      targetResolutionDate: shiftDay(date, 2), status: "In Progress" };
    assert.equal((await put("issues", payload(issue, fields))).status, 200);
    issueId = issue.id;
    const saved = await form("issues", issueId);
    assert.equal(saved.values.targetResolutionDate, fields.targetResolutionDate);
    const issueRegister = await list("issues");
    assert.deepEqual(issueRegister.columns.map(column => column.label), ["Date", "Issue", "Assigned to", "Due date", "Status"]);
    assert.ok(issueRegister.records.some(row => row.id === issueId && row.cells.assignedTo === assignee.label && row.cells.status === "In Progress"));
    assert.equal((await put("issues", payload(saved, { status: "Resolved", resolutionNotes: "QA barrier secured" }))).status, 200);
    const resolved = await form("issues", issueId);
    assert.equal(resolved.values.status, "Resolved");
    assert.equal(resolved.values.resolutionNotes, "QA barrier secured");
  });

  await t.test("an Employee's legacy valuation flag cannot expose rates or stop quantity recording", async () => {
    const membership = await ownerClient.from("organization_memberships").select("id").eq("organization_id", fixture.companyId)
      .eq("profile_id", fixture.employee.id).single();
    assert.equal(membership.error, null);
    const setRole = (enabled: boolean) => ownerClient.rpc("set_employee_summary_access", {
      target_membership_id: membership.data!.id, enabled,
    });
    const assignment = () => ownerClient.from("project_memberships");
    assert.equal((await setRole(true)).error, null);
    const withoutPermission = await form(work, workId);
    assert.doesNotMatch(JSON.stringify(withoutPermission), /individualValue|48731|633503/);
    assert.equal((await assignment().update({ view_work_values: true }).eq("project_id", north).eq("profile_id", fixture.employee.id)).error, null);
    const valued = await form(work, workId);
    assert.deepEqual(valued.individualValue, { rate: 48731, value: 633503, unit: "m³" });
    const quantitiesOnly = await get<EntryForm>(route(work, north, "/entry", workId) + "&quantitiesOnly=1");
    assert.equal(quantitiesOnly.individualValue, undefined);

    assert.equal((await setRole(false)).error, null);
    assert.equal((await assignment().select("view_work_values").eq("project_id", north).eq("profile_id", fixture.employee.id)
      .single()).data?.view_work_values, true);
    const workspace = await get<Workspace>("/v1/workspace");
    assert.equal(workspace.sites.find(site => site.id === north)?.role, "Employee");
    assert.equal(workspace.sites.find(site => site.id === north)?.canViewWorkValues, false);
    const quantity = await form(work, workId);
    assert.equal(quantity.values[WORK_QUANTITY], "13");
    assert.equal(quantity.canEdit, true);
    assert.doesNotMatch(JSON.stringify(quantity), /individualValue|48731|633503/);
    assert.equal((await put(work, payload(quantity, { [WORK_QUANTITY]: "13" }))).status, 200);
    assert.equal((await form(work, workId, admin)).individualValue?.rate, 48731);
  });

  await t.test("history is keyset-paged, searches past the first page and keeps recording rules", async () => {
    const older = shiftDay(date, -10);
    const middle = shiftDay(date, -5);
    const savedIssues = await ownerClient.from("site_issues").insert([
      { organization_id: fixture.companyId, project_id: north, record_date: older,
        title: "QA older calibration issue", description: "", status: "open" },
      ...Array.from({ length: 24 }, (_, i) => ({
        organization_id: fixture.companyId, project_id: north, record_date: middle,
        title: "QA issue filler " + i, description: "", status: "open" as const,
      })),
    ]).select("id,record_date");
    assert.equal(savedIssues.error, null, savedIssues.error?.message ?? "");
    const olderId = savedIssues.data?.find(row => row.record_date === older)?.id;
    assert.ok(olderId);

    const history = (metric: string, site = north, params: Record<string, string> = {}) =>
      sitePath(site, "records?") + new URLSearchParams({ view: "history", metric, ...params }).toString();
    const ownEarlier = await get<EntryForm>(route("issues", north, "/entry", undefined, fixture.previousDay));
    assert.equal((await put("issues", payload(ownEarlier, { title: "My saved issue" }),
      employee, north, false, fixture.previousDay)).status, 200);
    const first = await get<RecordsDay>(history("issues"));
    assert.equal(first.records.length, 20);
    assert.equal(first.records[0].id, issueId);
    assert.ok(first.records.some(row => row.id === ownEarlier.id && row.date === fixture.previousDay));
    assert.ok(first.next);
    assert.ok(!first.records.some(row => row.id === olderId));
    const second = await get<RecordsDay>(history("issues", north, { before: first.next }));
    assert.equal(second.records.at(-1)?.id, olderId);
    assert.ok(second.records.every(row => !first.records.some(firstRow => firstRow.id === row.id)));
    const sameDay = await ownerClient.from("site_issues").insert({
      id: "ffffffff" + randomUUID().slice(8), organization_id: fixture.companyId, project_id: north,
      record_date: date, title: "Earlier issue on the same day", description: "", status: "open",
    });
    assert.equal(sameDay.error, null, sameDay.error?.message ?? "");
    const latest = { ...payload(await form("issues"), { title: "QA latest issue" }), id: "00000000" + randomUUID().slice(8) };
    assert.equal((await put("issues", latest)).status, 200);
    assert.equal((await get<RecordsDay>(history("issues"))).records[0].id, latest.id);
    const found = await get<RecordsDay>(history("issues", north, { q: "older calibration" }));
    assert.deepEqual(found.records.map(row => [row.id, row.date]), [[olderId, older]]);
    const range = await get<RecordsDay>(history("issues", north, { from: older, to: middle, recordDate: older }));
    assert.ok(range.records.every(row => row.date >= older && row.date <= middle));
    assert.equal(range.canAdd, false);
    assert.equal((await get<EntryForm>(route("issues", north, "/entry", olderId, older))).canEdit, false);
    assert.equal((await get<RecordsDay>(history("issues", south))).canAdd, false);
    assert.equal((await get<RecordsDay>(history("issues", south, { q: "older calibration" }))).records.length, 0);
    assert.equal((await request(history("issues", fixture.otherCompanySite), employee)).status, 403);
    assert.equal((await request(history("issues", north, { before: older + ":invalid" }), employee)).status, 400);

    const currentWork = await fixture.admin.from("custom_tracking_entries").select("definition_snapshot,parameter_values")
      .eq("project_id", north).eq("id", workId).single();
    assert.ok(currentWork.data);
    const earlierWork = await ownerClient.from("custom_tracking_entries").insert(Array.from({ length: 21 }, (_, i) => ({
      organization_id: fixture.companyId, project_id: north, definition_id: workItem, record_date: middle,
      definition_snapshot: currentWork.data!.definition_snapshot, parameter_values: {
        ...currentWork.data!.parameter_values as Record<string, string>, work_sheet_remarks: "History work " + i,
      },
    }))).select("id");
    assert.equal(earlierWork.error, null, earlierWork.error?.message ?? "");
    const workFirst = await get<RecordsDay>(history("work-log", north, { item: work }));
    assert.equal(workFirst.records.length, 20);
    assert.ok(workFirst.next);
    const workNext = await get<RecordsDay>(history("work-log", north, { before: workFirst.next, item: work }));
    assert.ok(workNext.records.some(row => row.date === middle));
    assert.ok(workNext.records.every(row => row.metric === work));
    assert.doesNotMatch(JSON.stringify([workFirst, workNext]), /individualValue|48731|633503/);
    assert.equal((await get<RecordsDay>(history("work-log", north, { item: material }))).records.length, 0);

    const attendance = await get<RecordsDay>(history("attendance", north, { q: "Earlier standard attendance" }));
    assert.ok(attendance.records.some(row => row.date === fixture.previousDay));
    const machinery = await get<MachineryDay>(sitePath(north, "machinery-usage?view=history"));
    assert.ok(machinery.records.some(row => row.date === fixture.previousDay));
  });

  await t.test("Quick Record offers only writable actions and journal pages keep diary photos private", async () => {
    const quick = (site: string, day = date) => sitePath(site, "quick-record?date=" + day);
    assert.equal((await request(quick(north))).status, 401);
    const choices = await get<QuickRecordChoices>(quick(north));
    const dailyChoices = await get<DailyActivity>(sitePath(north, "on-site?date=" + date));
    assert.deepEqual(choices.actions, dailyChoices.quickActions);
    const ids = choices.actions.map(action => action.id);
    assert.ok(["attendance", "work-log", "daily-machinery-usage"].every(id => ids.includes(id)));
    assert.ok(ids.every(id => ["attendance", "work-log", "daily-machinery-usage", "daily-work-notes", "labour"].includes(id)));
    assert.deepEqual(choices.materials, []);
    assert.ok(dailyChoices.recordingLinks?.some(item => item.id === "accounts"));
    assert.equal((await get<EntryForm>(route("accounts", north, "/entry"))).canEdit, true);
    assert.equal((await get<SiteAccess>(sitePath(north, "access"))).site.earliestRecordingDay, shiftDay(date, -1));
    assert.deepEqual(await get(quick(south)), { actions: [], materials: [] });
    assert.deepEqual(await get(quick(north, shiftDay(date, -8))), { actions: [], materials: [] });

    const history = await fixture.admin.from("default_tracking_entries").select("definition")
      .eq("project_id", north).eq("id", diaryId).single();
    assert.ok(history.data);
    const added = await ownerClient.from("default_tracking_entries").insert(
      Array.from({ length: 13 }, (_, i) => ({
        id: randomUUID(), organization_id: fixture.companyId, project_id: north, metric_id: "daily-work-notes",
        record_date: shiftDay(date, -(i + 1)), definition: history.data!.definition,
        field_values: { date: shiftDay(date, -(i + 1)), works: "Journal history " + (i + 1), remarks: "" },
      })),
    );
    assert.equal(added.error, null, added.error?.message ?? "");
    const path = sitePath(north, "journal");
    const first = await get<JournalPage>(path);
    assert.equal(first.entries.length, 12);
    assert.equal(first.entries[0].id, diaryId);
    assert.equal(first.entries[0].remarks, "Corrected diary note");
    assert.equal(first.entries[0].photo?.caption, "QA concrete");
    assert.doesNotMatch(JSON.stringify(first), /storage\/v1|"base64"|"path"/);
    assert.ok(first.before);
    const second = await get<JournalPage>(path + "?before=" + first.before);
    assert.equal(second.entries.length, 2);
    assert.ok(second.entries.every(entry => entry.date < first.before!));
    assert.equal(second.before, undefined);
    assert.equal((await request(path + "?before=invalid", employee)).status, 400);
    assert.equal((await request(path, coAdmin)).status, 403);
    assert.equal((await request(sitePath(fixture.otherCompanySite, "journal"), employee)).status, 403);
    assert.equal((await get<JournalPage>(sitePath(south, "journal"))).entries.length, 0);
    const daily = await get<DailyActivity>(sitePath(north, "on-site?date=" + date));
    assert.equal(daily.diary?.photo?.id, first.entries[0].photo?.id);
  });

  await t.test("configured attendance records and custom schema versions can be corrected", async () => {
    const attendance = await get<AttendanceDay>(sitePath(north, "attendance?date=" + date));
    assert.ok(attendance.configured && !attendance.canEdit);
    const edited = await form("attendance");
    assert.equal(edited.definition.fields.find(field => field.id === "status")?.name, "Site attendance mark");
    const person = fixture.roster.find(item => item.project_id === north)!.id;
    assert.equal((await put("attendance", payload(edited, { employeeId: person, status: "Present", qa_shift: "Morning" }))).status, 200);
    assert.equal((await put("attendance", payload(await form("attendance", edited.id), { qa_shift: "Day shift" }))).status, 200);
    const daily = await get<DailyActivity>(sitePath(north, "on-site?date=" + date));
    assert.equal(daily.workforce?.attendance?.present, 1);
    assert.ok(daily.recordingLinks?.some(link => link.id === "issues"));
    const earlierDay = fixture.previousDay;
    const oldSheet = await get<AttendanceDay>(sitePath(north, "attendance?date=" + earlierDay));
    const oldId = oldSheet.rows.find(row => row.saved)?.recordId;
    assert.ok(oldId);
    const oldMark = await get<EntryForm>(route("attendance", north, "/entry", oldId, earlierDay));
    assert.equal(oldMark.values.notes, "Earlier standard attendance");
    assert.deepEqual(oldMark.definition.fields.map(field => field.id), ["status", "notes"]);
    assert.equal((await put("attendance", payload(oldMark, { notes: "Earlier standard mark corrected" }), employee, north, false, earlierDay)).status, 200);
    const reopened = await get<EntryForm>(route("attendance", north, "/entry", oldId, earlierDay));
    assert.equal(reopened.values.notes, "Earlier standard mark corrected");

    const savedMachine = JSON.stringify({ kind: "record", sourceMetricId: "machinery", recordId: fixture.hours, label: "QA Excavator" });
    const savedChoice = JSON.stringify({ kind: "choice", choiceId: inspectionChoice.id, label: inspectionChoice.label });
    inspectionId = await enter(activity, { machine: savedMachine, checked: savedChoice, reading: "-2.5",
      next_check: shiftDay(date, 1), previous_notes: "Historical inspection text" });
    const activityHistory = route(activity) + "&view=history";
    const firstInspection = (await get<RecordsDay>(activityHistory)).records[0];
    assert.deepEqual([firstInspection?.id, firstInspection?.title, firstInspection?.detail, firstInspection?.value],
      [inspectionId, "QA Excavator", "Checked", "-2.5 mm"]);
    const [definition, workspace] = await Promise.all([
      ownerClient.from("custom_tracking_definitions").select("updated_at").eq("id", customActivity).single(),
      ownerClient.from("project_tracking_workspaces").select("updated_at").eq("project_id", north).single(),
    ]);
    const reordered = [activityFields[1], activityFields[0], ...activityFields.slice(2)];
    const changed = await ownerClient.rpc("save_tracking_metric_with_role", {
      target_project_id: north, metric_id: customActivity, metric_name: "QA Equipment Inspection", sidebar_group: "Site Operations",
      metric_description: "", save_mode: "edit", expected_updated_at: definition.data!.updated_at,
      expected_workspace_updated_at: workspace.data!.updated_at, metric_parameters: reordered.filter(field => field.id !== "previous_notes")
        .map(field => field.id === "reading" ? { ...field, name: "Measured clearance", unit: "cm" } : field),
      metric_role: "activity", metric_status: "active",
    });
    assert.equal(changed.error, null, changed.error?.message ?? "");
    const current = await form(activity);
    assert.ok(!current.definition.fields.some(field => field.id === "previous_notes"));
    assert.deepEqual(current.definition.fields.slice(0, 2).map(field => field.id), ["checked", "machine"]);
    assert.equal(current.definition.fields.find(field => field.id === "reading")?.unit, "cm");
    const history = await form(activity, inspectionId);
    assert.deepEqual(history.definition.fields.slice(0, 2).map(field => field.id), ["machine", "checked"]);
    assert.equal(history.definition.fields.find(field => field.id === "reading")?.name, "Clearance");
    assert.equal(history.definition.fields.find(field => field.id === "reading")?.unit, "mm");
    assert.equal(history.values.previous_notes, "Historical inspection text");
    assert.equal(history.values.machine, savedMachine);
    const corrected = await put(activity, payload(history, { reading: "-3" }));
    assert.equal(corrected.status, 200);
    assert.equal(corrected.data.id, inspectionId);
    assert.equal((await form(activity, inspectionId)).values.previous_notes, "Historical inspection text");
    const rows = (await get<RecordsDay>(activityHistory)).records;
    assert.deepEqual(rows.map(({ id, title, detail, value }) => ({ id, title, detail, value })),
      [{ id: inspectionId, title: "QA Excavator", detail: "Checked", value: "-3 mm" }]);
  });

  await t.test("site changes and direct requests keep records and management permissions isolated", async () => {
    assert.deepEqual((await get<Workspace>("/v1/workspace")).sites.map(site => site.id).sort(), [north, south].sort());
    const metrics = (await get<MetricGroup[]>(sitePath(north, "metrics"))).flatMap(group => group.metrics);
    assert.ok(metrics.some(item => item.id === "work-log" && item.screen === "records"));
    assert.ok(metrics.some(item => item.id === "machinery" && item.screen === "reference"));
    assert.equal((await list("issues", south)).canAdd, false);
    const locked = await form("issues", (await list("issues", south)).records[0].id, employee, south);
    assert.equal(locked.canEdit, false);
    assert.equal((await put("issues", payload(locked, { title: "Denied change" }), employee, south)).status, 403);
    assert.equal((await request(route("daily-work-notes", south, "/entry", diaryId), employee)).status, 404);
    assert.equal((await request(route(work, fixture.unassigned), employee)).status, 403);
    assert.equal((await request(route(work, fixture.otherCompanySite), admin)).status, 403);
    assert.equal((await request(route("machinery"), admin)).status, 404);
    assert.equal((await request(sitePath(north, "rates"), admin)).status, 404);
    assert.equal((await request("/v1/reports", admin)).status, 404);
    assert.equal((await put("issues", payload(await form("issues", issueId), { title: "Denied redating" }), employee, north, false,
      shiftDay(date, -1))).status, 403);
  });

  if (process.env.MOBILE_QA_WEB_URL) await t.test("local website shows representative mobile records across the batch", async () => {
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
      const check = async (url: string, phrase: string, query?: Record<string, string>) => {
        await page.goto(new URL(dailyRecordHref(url, north, date, query), web).href);
        await page.getByText(phrase, { exact: true }).first().waitFor({ timeout: 9000 });
      };
      await check("/steel", "Received");
      await check("/accounts", "QA fuel delivery expense");
      await check("/work-log", "13", { item: workItem });
      await check("/stores", "QA Plate Compactor", { tab: "usage" });
      await check("/issues", "QA access barrier");
      await check("/daily-work-notes", "QA diary placement");
      await check("/custom-tracking/" + customMaterial, "Consumed");
      await check("/custom-tracking/" + customActivity, "Historical inspection text");
    } finally { await browser.close(); }
  });

  await t.test("whole Work Sheet and Stores grants apply to existing and new items under RLS and the mobile API", async () => {
    const worker = fixture.client();
    assert.equal((await worker.auth.signInWithPassword(fixture.employee)).error, null);
    const { data: assignment, error: assignmentError } = await ownerClient.from("project_memberships")
      .select("tracking_view_metric_ids,tracking_metric_ids").eq("project_id", north).eq("profile_id", fixture.employee.id).single();
    assert.equal(assignmentError, null);
    const unaffected = (ids: string[]) => ids.filter(id => ![work, "work-log", "stores", "store-items"].includes(id));
    const wholeGrants = [WHOLE_WORK_SHEET, "stores", "store-items"];
    async function grant(level: "view" | "edit" | "none") {
      const result = await ownerClient.from("project_memberships").update({
        tracking_view_metric_ids: [...unaffected(assignment!.tracking_view_metric_ids), ...(level !== "none" ? wholeGrants : [])],
        tracking_metric_ids: [...unaffected(assignment!.tracking_metric_ids), ...(level === "edit" ? wholeGrants : [])],
      }).eq("project_id", north).eq("profile_id", fixture.employee.id).select("id").single();
      assert.equal(result.error, null, result.error?.message ?? "");
    }
    const workCorrection = await form(work, workId);
    const usageId = (await list("stores")).records[0].id;
    const usageCorrection = await form("stores", usageId);
    const access = () => get<SiteAccess>(sitePath(north, "access"));
    const originalAccess = await access();
    assert.equal(originalAccess.site.canViewWorkValues, false);
    assert.equal((await access()).site.accessVersion, originalAccess.site.accessVersion);
    await grant("view");
    const viewAccess = await access();
    assert.notEqual(viewAccess.site.accessVersion, originalAccess.site.accessVersion);
    assert.equal(viewAccess.site.canViewStoresInventory, true);
    const future = randomUUID();
    const [definition, workspace] = await Promise.all([
      ownerClient.from("custom_tracking_definitions").select("parameters").eq("id", workItem).single(),
      ownerClient.from("project_tracking_workspaces").select("updated_at").eq("project_id", north).single(),
    ]);
    assert.equal(definition.error, null);
    assert.equal(workspace.error, null);
    const item = await ownerClient.rpc("create_work_item_with_rate", {
      target_project_id: north, metric_id: future, metric_name: "QA future work item", metric_description: "",
      metric_parameters: definition.data!.parameters!, sidebar_group: "Daily Work", metric_status: "active",
      save_mode: "create", expected_updated_at: null, expected_workspace_updated_at: workspace.data!.updated_at,
      metric_role: "activity", rate_unit: "m³", rate_amount: 200,
    });
    assert.equal(item.error, null, item.error?.message ?? "");
    const inventory = await ownerClient.from("store_items").insert({
      organization_id: fixture.companyId, project_id: north, name: "QA future store item",
      unit: "Nos", total_quantity: 1, status: "active",
    }).select("id").single();
    assert.equal(inventory.error, null, inventory.error?.message ?? "");
    const futureStore = inventory.data!.id;
    const workDefinitions = () => worker.from("custom_tracking_definitions").select("id").in("id", [workItem, future]);
    const inventoryItems = () => worker.from("store_items").select("id").in("id", [fixture.northStore, futureStore]);
    assert.equal((await workDefinitions()).data?.length, 2);
    assert.equal((await inventoryItems()).data?.length, 2);
    const inventoryRoute = (site: string) => sitePath(site, "reference-register?metric=stores");
    const visibleInventory = (await get<ReferenceRegister>(inventoryRoute(north))).sections[0].records;
    assert.ok(visibleInventory.some(row => row.id === futureStore && row.cells.unit === "Nos" && row.cells.quantity === "1"));
    assert.ok(!visibleInventory.some(row => row.id === fixture.southStore));
    assert.equal((await request(inventoryRoute(north), employee, "PUT", {})).status, 404);
    assert.equal((await list("work-log")).canAdd, false);
    assert.equal((await list("stores")).canAdd, false);
    assert.equal((await form(work, workId)).canEdit, false);
    assert.equal((await form("stores", usageId)).canEdit, false);
    assert.equal((await put(work, payload(workCorrection, { [WORK_QUANTITY]: "21" }))).status, 403);
    assert.equal((await put("stores", payload(usageCorrection, { used: "Yes" }))).status, 403);
    const directWork = () => worker.from("custom_tracking_entries").update({ parameter_values: { [WORK_QUANTITY]: "21" } })
      .eq("id", workId).select("id");
    const directInventory = () => worker.from("store_items").update({ name: "QA updated future store item" })
      .eq("id", futureStore).select("id");
    const directUsage = () => worker.from("store_usage").update({ used: true }).eq("id", usageId).select("id");
    for (const result of [await directWork(), await directInventory(), await directUsage()]) {
      assert.equal(result.data?.length ?? 0, 0);
      if (result.error) assert.equal(result.error.code, "42501");
    }
    await grant("edit");
    assert.notEqual((await access()).site.accessVersion, viewAccess.site.accessVersion);
    const workMetrics = (await list("work-log")).workItems?.map(item => item.id).sort();
    assert.deepEqual(workMetrics, [work, "custom:" + future].sort());
    assert.equal((await put(work, payload(await form(work, workId), { [WORK_QUANTITY]: "14" }))).status, 200);
    const futureId = await enter("custom:" + future, { [WORK_QUANTITY]: "2" });
    assert.equal((await form("custom:" + future, futureId)).individualValue, undefined);
    assert.equal((await worker.from("work_item_rate_events").select("id").eq("definition_id", future)).data?.length, 0);
    assert.ok((await worker.rpc("set_work_item_rate", {
      target_project_id: north, work_item_id: future, rate_unit: "m³", rate_amount: 300,
    })).error);
    assert.equal((await directInventory()).data?.length, 1);
    const nextInventory = await form("stores");
    assert.ok(nextInventory.definition.fields.find(field => field.id === "storeItemId")?.options?.some(option => option.id === futureStore));
    await enter("stores", { storeItemId: futureStore, used: "Yes" });
    assert.ok((await get<DailyActivity>(sitePath(north, "on-site") + "?date=" + date)).work?.some(item => item.quantity === 2));
    assert.ok((await get<QuickRecordChoices>(sitePath(north, "quick-record") + "?date=" + date)).actions.some(action => action.id === "work-log"));
    assert.equal((await request(route("custom:" + future, south), employee)).status, 403);
    assert.equal((await list("stores", south)).canAdd, false);
    await grant("none");
    assert.equal((await access()).site.canViewStoresInventory, false);
    assert.equal((await request(inventoryRoute(north), employee)).status, 403);
    assert.equal((await workDefinitions()).data?.length, 0);
    assert.equal((await inventoryItems()).data?.length, 0);
    assert.equal((await request(route("work-log"), employee)).status, 403);
    assert.equal((await request(route("stores"), employee)).status, 403);
    assert.ok((await list("steel")).records.length > 0);
  });
});
