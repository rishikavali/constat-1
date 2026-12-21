import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { businessDay } from "../../src/lib/entry-edit-window";
import type { Database } from "../../src/lib/supabase/database.types";
import { createConfirmedLocalUser, createLocalOwnerFixture } from "./local-owner-fixture";

const employees = ["First QA engineer", "Second QA engineer"];
const guardedSave = "/rest/v1/rpc/save_web_technical_attendance_day";
const guardedClear = "/rest/v1/rpc/clear_technical_attendance_day";
const mobileBase = process.env.CONSTAT_MOBILE_QA_URL;
type OpenDay = { revision: string; legacy: Array<{ status: string; notes: string }> };
type MobileDay = { revision: string; rows: Array<{ employeeId: string }> };

async function signIn(page: Page, fixture: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: /Email Address/ }).fill(fixture.email);
  await page.locator('input[name="password"]').fill(fixture.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function attendanceFixture(page: Page, date = businessDay()) {
  const fixturePath = process.env.CONSTAT_WEB_ATTENDANCE_QA_FIXTURE;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const hosted = fixturePath && JSON.parse(readFileSync(fixturePath, "utf8")) as {
    email: string; password: string; siteId: string; organizationId: string;
    writer?: { email: string; password: string };
  };
  if (hosted) {
    // Check the target independently before sending hosted fixture credentials.
    const origin = process.env.EXPO_PUBLIC_CONSTAT_WEBSITE_ORIGIN?.trim().replace(/\/+$/, "");
    if (!origin?.startsWith("https://") || new URL(origin).origin !== origin) {
      throw new Error("Set EXPO_PUBLIC_CONSTAT_WEBSITE_ORIGIN to the trusted staging HTTPS origin.");
    }
    expect(process.env.PLAYWRIGHT_TEST_BASE_URL).toBe(origin);
    expect(supabaseUrl).toBe("https://ckyhjqyswmswewmkwcnb.supabase.co");
    if (mobileBase) expect(mobileBase).toBe(supabaseUrl + "/functions/v1/constat-mobile");
    expect(hosted.email).toMatch(/^constat-attendance-qa-[0-9a-f-]+@example\.test$/);
    await signIn(page, hosted);
  }
  const local = hosted ? undefined : await createLocalOwnerFixture(page, "Attendance concurrency QA");
  const fixture = hosted || local!;
  if (!hosted && mobileBase) expect(new URL(mobileBase).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  const owner = createClient<Database>(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await owner.auth.signInWithPassword({ email: fixture.email, password: fixture.password })).error).toBeNull();
  if (!hosted) {
    const result = await owner.from("technical_employees").insert(employees.map(name => ({
      organization_id: fixture.organizationId, project_id: fixture.siteId, name, designation: "Engineer",
    })));
    expect(result.error).toBeNull();
  }
  const scope = { target_project_id: fixture.siteId, target_date: date };
  async function savedDay(submissionId?: string) {
    const result = await owner.rpc("read_technical_attendance_day", { ...scope, target_submission_id: submissionId });
    expect(result.error).toBeNull();
    return result.data as OpenDay & { submissionApplied: boolean };
  }
  return { ...fixture, owner, scope, savedDay, local, hostedWriter: hosted ? hosted.writer : undefined };
}

async function openEditor(page: Page, scope?: { target_project_id: string; target_date: string }) {
  if (scope) {
    const params = new URLSearchParams({ record: "new", reportSite: scope.target_project_id, reportDate: scope.target_date });
    await page.goto("/attendance?" + params);
  } else {
    await page.goto("/attendance");
    await page.getByRole("button", { name: "Mark attendance", exact: true }).first().click();
  }
  const editor = page.getByRole("dialog", { name: /^(Mark|Edit) attendance$/ });
  await expect(editor.getByRole("group", { name: "Attendance for " + employees[0] })).toBeVisible();
  return editor;
}

async function mark(editor: Locator, status: "Present" | "Absent", note: string) {
  for (const employee of employees) {
    await editor.getByRole("group", { name: "Attendance for " + employee }).getByRole("button", { name: status }).click();
    await editor.getByRole("textbox", { name: "Notes for " + employee }).fill(note);
  }
}

async function save(page: Page, editor: Locator, status: number) {
  const result = page.waitForResponse(response => response.url().endsWith(guardedSave) && response.request().method() === "POST");
  await editor.getByRole("button", { name: "Save attendance" }).click();
  const response = await result;
  expect(response.status() === 200 || response.status() === 204 ? 204 : response.status()).toBe(status);
  return response.request().postDataJSON() as { expected_revision: string; target_submission_id: string };
}

async function review(editor: Locator, savedNote: string, draftNote: string) {
  await expect(editor.getByRole("alert")).toContainText("Newer attendance was saved");
  await expect(editor.getByRole("button", { name: "Save attendance" })).toBeDisabled();
  await editor.getByRole("button", { name: "Review latest attendance" }).click();
  await expect(editor.getByRole("table")).toContainText(savedNote);
  await editor.getByRole("button", { name: "Back to draft" }).click();
  await expect(editor.getByRole("textbox", { name: "Notes for " + employees[0] })).toHaveValue(draftNote);
}

test("browser and mobile keep the winning day and recover a committed lost response", async ({ page, browser, baseURL }) => {
  test.skip(!mobileBase, "Provide the disposable mobile API in CONSTAT_MOBILE_QA_URL.");
  test.setTimeout(120_000);
  const fixture = await attendanceFixture(page);
  const other = await browser.newPage({ baseURL });
  try {
    await signIn(other, fixture);
    const before = await fixture.savedDay();
    expect(before.legacy).toHaveLength(0);
    const [first, second] = await Promise.all([openEditor(page), openEditor(other)]);
    await mark(first, "Present", "Browser winner");
    await mark(second, "Absent", "Second browser draft");
    const winning = await save(page, first, 204);
    const rejected = await save(other, second, 409);
    expect(winning.expected_revision).toBe(before.revision);
    expect(rejected.expected_revision).toBe(before.revision);
    const after = await fixture.savedDay();
    expect(after.legacy.map(row => [row.status, row.notes])).toEqual([
      ["present", "Browser winner"], ["present", "Browser winner"],
    ]);
    await review(second, "Browser winner", "Second browser draft");

    const login = await fetch(mobileBase + "/v1/session", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: fixture.email, password: fixture.password }),
    });
    expect(login.status).toBe(201);
    const { token } = await login.json() as { token: string };
    const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
    const path = mobileBase + "/v1/sites/" + fixture.siteId + "/attendance?date=" + fixture.scope.target_date;
    async function mobileDay(): Promise<MobileDay> {
      const response = await fetch(path, { headers });
      expect(response.status).toBe(200);
      return await response.json();
    }
    function mobileSave(day: MobileDay, notes: string) {
      return fetch(path, { method: "PUT", headers, body: JSON.stringify({
        revision: day.revision, submissionId: crypto.randomUUID(),
        entries: day.rows.map(row => ({ employeeId: row.employeeId, status: "absent", notes, values: {} })),
      }) });
    }
    try {
      const mobileBaseline = await mobileDay();
      const correction = await openEditor(page);
      await mark(correction, "Present", "Website correction");
      await save(page, correction, 204);
      expect((await mobileSave(mobileBaseline, "Stale mobile correction")).status).toBe(409);

      const webDraft = await openEditor(page);
      await mark(webDraft, "Present", "Stale website correction");
      expect((await mobileSave(await mobileDay(), "Mobile correction")).status).toBe(200);
      await save(page, webDraft, 409);
      await review(webDraft, "Mobile correction", "Stale website correction");
      await webDraft.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Discard changes" }).click();

      const lost = await openEditor(page);
      await mark(lost, "Present", "Committed browser save");
      let submissionId = "";
      await page.route("**" + guardedSave, async route => {
        submissionId = route.request().postDataJSON().target_submission_id;
        expect((await route.fetch()).ok()).toBeTruthy();
        await route.abort();
      }, { times: 1 });
      await lost.getByRole("button", { name: "Save attendance" }).click();
      await expect(lost.getByRole("alert")).toContainText("The save could not be confirmed");
      expect((await fixture.savedDay(submissionId)).submissionApplied).toBe(true);
      expect((await fixture.savedDay()).legacy.map(row => row.notes)).toEqual(["Committed browser save", "Committed browser save"]);
      expect((await mobileSave(await mobileDay(), "Newer after lost reply")).status).toBe(200);
      const newer = await fixture.savedDay();
      await lost.getByRole("button", { name: "Retry save" }).click();
      await expect(lost).toBeHidden();
      await expect(page.getByText("Attendance saved for", { exact: false })).toBeVisible();
      expect(await fixture.savedDay()).toEqual(newer);
    } finally {
      await fetch(mobileBase + "/v1/session", { method: "DELETE", headers });
    }
  } finally {
    await other.close();
    await fixture.owner.auth.signOut();
  }
});

test("Clear day keeps a stale draft and replay leaves new marks intact", async ({ page }) => {
  const fixture = await attendanceFixture(page, process.env.CONSTAT_WEB_ATTENDANCE_QA_CLEAR_DATE ?? businessDay());
  const { owner, scope, savedDay } = fixture;
  const actor = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const credentials = fixture.hostedWriter ?? await (async () => {
    const { admin, organizationId, siteId } = fixture.local!;
    const id = crypto.randomUUID();
    const email = "attendance-clear-qa-" + id + "@example.test";
    const password = "QA-" + id + "!";
    expect((await admin.from("employee_invitations").insert({
      organization_id: organizationId, invitee_email: email, expires_at: new Date(Date.now() + 86400000).toISOString(),
    })).error).toBeNull();
    const account = await createConfirmedLocalUser(admin, {
      email, password,
      user_metadata: { full_name: "QA Attendance Writer", username: "att_" + id.replaceAll("-", "") },
    });
    expect(account.error).toBeNull();
    const user = account.data.user!.id;
    expect((await admin.from("organization_memberships").insert({
      organization_id: organizationId, profile_id: user, role: "employee", status: "approved", approved_at: new Date().toISOString(),
    })).error).toBeNull();
    expect((await owner.from("project_memberships").insert({
      organization_id: organizationId, project_id: siteId, profile_id: user, status: "active",
      tracking_metric_ids: ["attendance"], tracking_view_metric_ids: ["attendance"],
    })).error).toBeNull();
    return { email, password };
  })();
  try {
    if (!fixture.local) expect(credentials.email).toMatch(/^constat-attendance-clear-qa-[0-9a-f-]+@example\.test$/);
    const writer = await actor.auth.signInWithPassword(credentials);
    expect(writer.error).toBeNull();
    expect(writer.data.user!.id).not.toBe((await owner.auth.getUser()).data.user!.id);
    const people = await owner.from("technical_employees").select("id").eq("project_id", scope.target_project_id);
    expect(people.error).toBeNull();
    expect(people.data).toHaveLength(2);
    const write = (client: typeof owner, revision: string, note: string) => client.rpc("save_web_technical_attendance_day", {
      ...scope, expected_revision: revision, target_submission_id: crypto.randomUUID(),
      attendance_entries: people.data!.map(person => ({ employee_id: person.id, status: "present", notes: note })),
    });
    const empty = await savedDay();
    expect(empty.legacy).toHaveLength(0);
    expect((await write(owner, empty.revision, "Before clear")).error).toBeNull();
    const original = await savedDay();
    const editor = await openEditor(page, scope);
    await editor.getByRole("textbox", { name: "Notes for " + employees[0] }).fill("Retained clear draft");
    await editor.getByRole("button", { name: "Clear day" }).click();
    const confirmation = page.getByRole("alertdialog", { name: "Clear this day’s attendance?" });
    expect((await write(actor, original.revision, "Saved by another user")).error).toBeNull();
    const winning = await savedDay();
    const response = page.waitForResponse(result => result.url().endsWith(guardedClear));
    await confirmation.getByRole("button", { name: "Confirm" }).click();
    const rejected = await response;
    expect(rejected.status()).toBe(409);
    expect(rejected.request().postDataJSON()).toEqual(expect.objectContaining({ ...scope, expected_revision: original.revision }));
    expect(await savedDay()).toEqual(winning);
    await review(editor, "Saved by another user", "Retained clear draft");
    await expect(editor.getByRole("button", { name: "Clear day" })).toBeDisabled();
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Discard changes" }).click();

    const reopened = await openEditor(page, scope);
    let submitted: Database["public"]["Functions"]["clear_technical_attendance_day"]["Args"] | undefined;
    await page.route("**" + guardedClear, async route => {
      submitted = route.request().postDataJSON();
      expect((await route.fetch()).ok()).toBeTruthy();
      await route.abort();
    }, { times: 1 });
    await reopened.getByRole("button", { name: "Clear day" }).click();
    await confirmation.getByRole("button", { name: "Confirm" }).click();
    await expect(reopened.getByRole("alert")).toContainText("The clear could not be confirmed");
    expect(submitted).toEqual(expect.objectContaining({ ...scope, expected_revision: winning.revision }));
    const applied = await savedDay(submitted!.target_submission_id);
    expect(applied.legacy).toHaveLength(0);
    expect(applied.submissionApplied).toBe(true);
    expect((await write(actor, applied.revision, "New attendance after clear")).error).toBeNull();
    const latest = await savedDay();
    await reopened.getByRole("button", { name: "Retry clear" }).click();
    await expect(reopened).toBeHidden();
    await expect(page.getByText("Attendance clear confirmed.")).toBeVisible();
    expect(await savedDay()).toEqual(latest);
    // A retry that reaches the write RPC also observes the original receipt.
    expect((await owner.rpc("clear_technical_attendance_day", submitted!)).error).toBeNull();
    expect(await savedDay()).toEqual(latest);
  } finally {
    await actor.auth.signOut();
    await owner.auth.signOut();
  }
});

test("older-client whole-day save asks for a refresh without changing the day", async ({ page }) => {
  const fixture = await attendanceFixture(page);
  try {
    const before = await fixture.savedDay();
    const people = await fixture.owner.from("technical_employees").select("id").eq("project_id", fixture.siteId);
    expect(people.error).toBeNull();
    const response = await fixture.owner.rpc("save_technical_attendance_day", {
      ...fixture.scope,
      attendance_entries: people.data!.map(person => ({ employee_id: person.id, status: "present", notes: "Old form attempt" })),
    });
    expect(response.status).toBe(428);
    expect(response.error?.message).toMatch(/Keep a copy of your changes, refresh the page/);
    expect(await fixture.savedDay()).toEqual(before);
  } finally {
    await fixture.owner.auth.signOut();
  }
});
