import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { businessDay } from "../../src/lib/entry-edit-window";
import type { Database } from "../../src/lib/supabase/database.types";
import { createLocalOwnerFixture } from "./local-owner-fixture";

const employees = ["First QA engineer", "Second QA engineer"];
const guardedSave = "/rest/v1/rpc/save_web_technical_attendance_day";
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

async function attendanceFixture(page: Page) {
  const fixturePath = process.env.CONSTAT_WEB_ATTENDANCE_QA_FIXTURE;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const hosted = fixturePath && JSON.parse(readFileSync(fixturePath, "utf8")) as {
    email: string; password: string; siteId: string; organizationId: string;
  };
  if (hosted) {
    expect(process.env.PLAYWRIGHT_TEST_BASE_URL).toBe("https://constat-staging-app.vercel.app");
    expect(supabaseUrl).toBe("https://ckyhjqyswmswewmkwcnb.supabase.co");
    if (mobileBase) expect(mobileBase).toBe(supabaseUrl + "/functions/v1/constat-mobile");
    expect(hosted.email).toMatch(/^constat-attendance-qa-[0-9a-f-]+@example\.test$/);
    await signIn(page, hosted);
  }
  const fixture = hosted || await createLocalOwnerFixture(page, "Attendance concurrency QA");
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
  const scope = { target_project_id: fixture.siteId, target_date: businessDay() };
  async function savedDay(submissionId?: string) {
    const result = await owner.rpc("read_technical_attendance_day", { ...scope, target_submission_id: submissionId });
    expect(result.error).toBeNull();
    return result.data as OpenDay & { submissionApplied: boolean };
  }
  return { ...fixture, owner, scope, savedDay };
}

async function openEditor(page: Page) {
  await page.goto("/attendance");
  await page.getByRole("button", { name: "Mark attendance", exact: true }).first().click();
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
