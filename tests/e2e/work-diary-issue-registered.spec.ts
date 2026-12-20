import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { readFile } from "node:fs/promises";
import { businessDay } from "../../src/lib/entry-edit-window";
import { displayDate, shiftDay } from "../../src/lib/format";
import type { Database } from "../../src/lib/supabase/database.types";
import { login } from "./helpers";
import { createConfirmedLocalUser, createLocalOwnerFixture } from "./local-owner-fixture";

const diary = "/daily-work-notes?period=All+time";
const createIssue = (page: Page) => page.getByRole("button", { name: "Create issue from this note", exact: true });
const issueForm = (page: Page) => page.getByRole("dialog", { name: "Report issue", exact: true });

async function signInOwner(email: string, password: string) {
  const owner = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();
  return owner;
}

async function addNote(page: Page, date: string, remarks = "") {
  await page.goto(diary);
  await page.locator(".register-toolbar").getByRole("button", { name: "Add daily note" }).click();
  const form = page.getByRole("dialog", { name: "Add Work Diary" });
  await form.getByRole("textbox", { name: "Date", exact: true }).fill(date);
  await form.getByRole("textbox", { name: "Work 1 *" }).fill("Checked the pump");
  await form.getByRole("button", { name: "Add work line" }).click();
  await form.getByRole("textbox", { name: "Work 2 *" }).fill("Inspected the hose");
  await form.getByRole("textbox", { name: "General remarks" }).fill(remarks);
  await form.getByRole("button", { name: "Save record" }).click();
  await expect(form).toBeHidden();
}

async function openNote(page: Page, date: string) {
  await page.getByRole("button", { name: `View Work Diary for ${displayDate(date)}` }).click();
  const note = page.getByRole("dialog", { name: `Work Diary · ${displayDate(date)}` });
  await expect(note).toContainText("Checked the pump");
  return note;
}

test("a diary issue is an editable draft until saved, and cancel and save preserve the original note", async ({ page }) => {
  const { admin, siteId } = await createLocalOwnerFixture(page, "Diary issue QA");
  const date = shiftDay(businessDay(), -5);
  const remarks = "Replace the hose clamp.";
  await addNote(page, date, remarks);
  const original = await admin.from("default_tracking_entries").select("*").eq("project_id", siteId).single();
  expect(original.error).toBeNull();
  const issues = () => admin.from("site_issues").select("project_id, title, description, record_date, target_resolution_date").eq("project_id", siteId);
  const note = await openNote(page, date);
  const url = page.url();
  const action = createIssue(page);
  const form = issueForm(page);
  const details = form.getByRole("textbox", { name: "Details" });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(action).toBeVisible();
    expect(await note.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await action.click();
    await expect(details).toHaveValue(remarks);
    await expect(form.getByRole("textbox", { name: "Date", exact: true })).toHaveValue(displayDate(date));
    await expect(form.getByRole("textbox", { name: "Target resolution date", exact: true })).toHaveValue("");
    await expect(form.getByRole("textbox", { name: /^Issue/ })).toHaveValue("");
    expect((await issues()).data).toEqual([]);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(form).toBeHidden();
    await expect(note).toContainText(remarks);
    await expect(page).toHaveURL(url);
  }
  await action.click();
  await details.fill("Discard this draft");
  await form.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard changes" }).click();
  await expect(note).toContainText(remarks);
  expect((await issues()).data).toEqual([]);
  await action.click();
  await expect(details).toHaveValue(remarks);
  await form.getByRole("textbox", { name: /^Issue/ }).fill("Loose clamp");
  await details.fill("Fit a new clamp at the pump.");
  await form.getByRole("button", { name: "Report issue" }).click();
  await expect(form).toBeHidden();
  await expect(note).toContainText(remarks);
  expect((await issues()).data).toEqual([{ project_id: siteId, title: "Loose clamp",
    description: "Fit a new clamp at the pump.", record_date: date, target_resolution_date: null }]);
  expect((await admin.from("default_tracking_entries").select("*").eq("project_id", siteId)).data).toEqual([original.data]);
  await page.goto("/issues?period=All+time");
  await page.getByRole("button", { name: "View Loose clamp" }).click();
  await expect(page.getByRole("dialog", { name: "Loose clamp" })).toContainText("Fit a new clamp at the pump.");
});

test("the issue grant and employee recording window are independent of Work Diary edit access", async ({ page, browser }) => {
  const { admin, email, password, organizationId, siteId } = await createLocalOwnerFixture(page, "Diary access QA");
  const today = businessDay();
  const oldDate = shiftDay(today, -4);
  const yesterday = shiftDay(today, -1);
  await addNote(page, oldDate, "   ");
  await addNote(page, yesterday);
  const owner = await signInOwner(email, password);
  const workerEmail = `diary-${crypto.randomUUID()}@example.test`;
  expect((await admin.from("employee_invitations").insert({
    organization_id: organizationId, invitee_email: workerEmail, expires_at: new Date(Date.now() + 86400000).toISOString(),
  })).error).toBeNull();
  const worker = await createConfirmedLocalUser(admin, { email: workerEmail, password,
    user_metadata: { full_name: "Diary QA Employee" } });
  expect(worker.error).toBeNull();
  const workerId = worker.data.user!.id;
  expect((await admin.from("organization_memberships").insert({
    organization_id: organizationId, profile_id: workerId, role: "employee", status: "approved", approved_at: new Date().toISOString(),
  })).error).toBeNull();
  expect((await owner.from("project_memberships").insert({
    organization_id: organizationId, project_id: siteId, profile_id: workerId, status: "active",
    tracking_view_metric_ids: ["daily-work-notes", "issues"], tracking_metric_ids: ["daily-work-notes"],
  })).error).toBeNull();

  const staff = await browser.newPage({ baseURL: new URL(page.url()).origin });
  try {
    await login(staff, workerEmail, password, "/on-site");
    await staff.goto(diary);
    await openNote(staff, yesterday);
    await expect(staff.getByRole("button", { name: "Edit record" })).toBeVisible();
    await expect(createIssue(staff)).toHaveCount(0);
    expect((await owner.from("project_memberships").update({ tracking_metric_ids: ["issues"] })
      .eq("project_id", siteId).eq("profile_id", workerId)).error).toBeNull();
    await staff.goto(diary);
    const recent = await openNote(staff, yesterday);
    await expect(recent.getByRole("button", { name: "Edit record" })).toHaveCount(0);
    await createIssue(staff).click();
    const form = issueForm(staff);
    const date = form.getByRole("textbox", { name: /^Date\b/ });
    const details = form.getByRole("textbox", { name: "Details" });
    await expect(date).toHaveValue(displayDate(yesterday));
    await expect(details).toHaveValue("Checked the pump\nInspected the hose");
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(recent).toBeVisible();
    await recent.locator(".record-view-actions").getByRole("button", { name: "Close" }).click();
    await openNote(staff, oldDate);
    await createIssue(staff).click();
    await expect(date).toHaveValue("");
    const expected = `Work Diary · ${displayDate(oldDate)}\nChecked the pump\nInspected the hose`;
    await expect(details).toHaveValue(expected);
    const target = form.getByRole("textbox", { name: "Target resolution date", exact: true });
    await expect(target).toHaveValue("");
    await form.getByRole("textbox", { name: /^Issue/ }).fill("Hose inspection");
    await date.fill(oldDate);
    await form.getByRole("button", { name: "Report issue" }).click();
    await expect(form.getByRole("alert")).toBeVisible();
    await date.fill(today);
    await target.fill(shiftDay(today, 3));
    await form.getByRole("button", { name: "Report issue" }).click();
    await expect(form).toBeHidden();
    expect((await owner.from("site_issues").select("record_date, description, target_resolution_date").eq("project_id", siteId)).data)
      .toEqual([{ record_date: today, description: expected, target_resolution_date: shiftDay(today, 3) }]);
  } finally {
    await staff.close();
  }
});

test("the shortcut follows the site's configured issue form and disappears when Site issues is hidden", async ({ page }) => {
  const { email, password, siteId, organizationId } = await createLocalOwnerFixture(page, "Configured diary QA");
  const owner = await signInOwner(email, password);
  const date = shiftDay(businessDay(), -3);
  await addNote(page, date, "Barrier needs repair");
  const catalog = JSON.parse(await readFile("src/lib/default-tracking-catalog.json", "utf8"));
  const parameters = catalog.issues.parameters.filter((field: { id: string }) => ["date", "title", "description"].includes(field.id));
  expect((await owner.from("project_tracking_workspaces").insert({
    id: siteId, organization_id: organizationId, project_id: siteId, defaults_version: 2,
    default_metric_overrides: [{ id: "issues", name: "Site faults", description: "", group: "Site Operations", parameters }],
  })).error).toBeNull();
  await page.goto(diary);
  await openNote(page, date);
  await createIssue(page).click();
  const form = page.getByRole("dialog", { name: "Add Site faults" });
  await expect(form.getByRole("textbox", { name: "Date", exact: true })).toHaveValue(displayDate(date));
  await expect(form.getByRole("textbox", { name: /^Description/ })).toHaveValue("Barrier needs repair");
  await form.getByRole("textbox", { name: /^Title/ }).fill("Damaged barrier");
  await form.getByRole("button", { name: "Save record" }).click();
  await expect(form).toBeHidden();
  const saved = await owner.from("default_tracking_entries").select("field_values").eq("project_id", siteId).eq("metric_id", "issues").single();
  expect(saved.data?.field_values).toEqual({ date, title: "Damaged barrier", description: "Barrier needs repair" });
  expect((await owner.from("site_issues").select("id").eq("project_id", siteId)).data).toEqual([]);
  expect((await owner.from("project_tracking_workspaces").update({ hidden_items: ["issues"] }).eq("project_id", siteId)).error).toBeNull();
  await page.goto(diary);
  await openNote(page, date);
  await expect(createIssue(page)).toHaveCount(0);
});
