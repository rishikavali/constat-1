import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import { login, setReportingPreset } from "./helpers";
import { createConfirmedLocalUser, createLocalOwnerFixture } from "./local-owner-fixture";

test("duplicate issue assignees show visible usernames and save the chosen ID", async ({ page, browser }) => {
  const { admin, email, password, organizationId, siteId } = await createLocalOwnerFixture(page, "Issue owner");
  const owner = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();

  const people = [];
  for (const team of ["north", "south"]) {
    const username = `${team}_${crypto.randomUUID().slice(0, 8)}`;
    const staffEmail = `${username}@example.test`;
    expect((await admin.from("employee_invitations").insert({
      organization_id: organizationId, invitee_email: staffEmail, expires_at: new Date(Date.now() + 86400000).toISOString(),
    })).error).toBeNull();
    const staff = await createConfirmedLocalUser(admin, { email: staffEmail, password,
      user_metadata: { full_name: "Sam Rao", username } });
    expect(staff.error).toBeNull();
    const id = staff.data.user!.id;
    expect((await admin.from("organization_memberships").insert({
      organization_id: organizationId, profile_id: id, role: "employee", status: "approved", approved_at: new Date().toISOString(),
    })).error).toBeNull();
    expect((await owner.from("project_memberships").insert({
      organization_id: organizationId, project_id: siteId, profile_id: id, status: "active",
      tracking_view_metric_ids: ["issues"], tracking_metric_ids: team === "north" ? ["issues"] : [],
    })).error).toBeNull();
    people.push({ id, email: staffEmail, label: `Sam Rao · @${username}` });
  }

  await page.goto("/issues?period=All+time");
  for (const [index, person] of people.entries()) {
    await page.setViewportSize({ width: index === 0 ? 1440 : 390, height: 900 });
    await page.getByRole("button", { name: "Report issue", exact: true }).first().click();
    const form = page.getByRole("dialog", { name: "Report issue" });
    const title = `Gate repair ${index + 1}`;
    await form.getByRole("textbox", { name: /^Issue/ }).fill(title);
    const picker = form.getByRole("combobox", { name: "Assigned to" });
    await picker.click();
    const menu = form.getByRole("listbox");
    await expect(menu.getByRole("option")).toHaveCount(4);
    await expect(menu.getByRole("option", { name: "Issue owner", exact: true })).toBeVisible();
    const choice = menu.getByRole("option", { name: person.label, exact: true });
    await expect(choice).toBeVisible();
    await choice.click();
    await expect(picker).toHaveValue(person.id);
    await expect(picker.locator("option:checked")).toHaveText(person.label);
    await form.getByRole("button", { name: "Report issue", exact: true }).click();
    await expect(form).toBeHidden();
    const saved = await owner.from("site_issues").select("assigned_to, assigned_to_name").eq("project_id", siteId).eq("title", title).single();
    expect(saved.data).toEqual({ assigned_to: person.id, assigned_to_name: "Sam Rao" });
  }

  const employee = await browser.newPage({ baseURL: new URL(page.url()).origin });
  try {
    await login(employee, people[0].email, password, "/on-site");
    await employee.goto("/issues");
    await employee.getByRole("button", { name: "Report issue", exact: true }).first().click();
    const picker = employee.getByRole("combobox", { name: "Assigned to" });
    await expect(picker.locator(`option[value="${people[0].id}"]`)).toHaveText(people[0].label);
    await expect(picker.locator(`option[value="${people[1].id}"]`)).toHaveText(`Sam Rao · ID ${people[1].id.slice(0, 8)}`);
  } finally {
    await employee.close();
  }
});

test("registered issue assignment is site-scoped and resolving captures the authenticated actor", async ({ page, browser }) => {
  const owner = await createLocalOwnerFixture(page, "Issue follow-up QA");
  const ownerClient = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await ownerClient.auth.signInWithPassword({ email: owner.email, password: owner.password })).error).toBeNull();

  const otherContext = await browser.newContext();
  const outsider = await createLocalOwnerFixture(await otherContext.newPage(), "Other organization QA");
  const outsiderClient = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await outsiderClient.auth.signInWithPassword({ email: outsider.email, password: outsider.password })).error).toBeNull();
  expect((await outsiderClient.rpc("site_issue_assignees", { target_project_id: owner.siteId })).data).toEqual([]);

  await page.goto("/issues?period=All+time");
  const openTab = page.getByRole("tab", { name: /^Open\b/ });
  const emptyTitle = page.locator(".site-issues-table").getByRole("heading");
  const search = page.getByRole("textbox", { name: "Search site issues…" });
  await openTab.click();
  await expect(emptyTitle).toHaveText("No open issues");
  await page.getByRole("tab", { name: /^All\b/ }).click();
  await page.getByRole("button", { name: "Report issue", exact: true }).first().click();
  const form = page.getByRole("dialog", { name: "Report issue" });
  await form.getByRole("textbox", { name: /^Issue/ }).fill("QA gate latch repair");
  const picker = form.getByRole("combobox", { name: "Assigned to" });
  await expect(picker).toBeEnabled();
  await expect(picker.locator("option")).toHaveText(["Unassigned", "Issue follow-up QA"]);
  await picker.selectOption(owner.ownerId);
  const yesterday = shiftDay(today(), -1);
  await form.getByRole("textbox", { name: "Target resolution date", exact: true }).fill(yesterday);
  await form.getByRole("button", { name: "Report issue", exact: true }).click();
  await expect(form).toBeHidden();
  const saved = await ownerClient.from("site_issues").select("*").eq("project_id", owner.siteId).single();
  expect(saved.error).toBeNull();
  expect(saved.data).toMatchObject({ assigned_to: owner.ownerId, assigned_to_name: "Issue follow-up QA", target_resolution_date: yesterday });
  expect((await ownerClient.from("site_issues").update({ assigned_to: outsider.ownerId }).eq("id", saved.data!.id).select("id").single()).error)
    .toMatchObject({ code: "23514" });
  expect((await outsiderClient.from("site_issues").select("id").eq("project_id", owner.siteId)).data).toEqual([]);

  await page.reload();
  const register = page.getByRole("region", { name: "Records table" });
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(register).toBeVisible();
    await expect(register.getByRole("columnheader")).toHaveText(["Sl. No.", "Date", "Issue", "Assigned to", "Due date", "Status"]);
    await expect(register.getByRole("row").filter({ hasText: "QA gate latch repair" })).toContainText("Issue follow-up QA");
    await expect(register.getByRole("row").filter({ hasText: "QA gate latch repair" })).toContainText(displayDate(yesterday));
    await expect(register.getByText("Overdue", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.getByRole("tab", { name: /^Resolved\b/ }).click();
  await expect(emptyTitle).toHaveText("No matching records");
  await openTab.click();
  await search.fill("unmatched issue");
  await expect(emptyTitle).toHaveText("No matching records");
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(page.getByRole("tab", { name: /^All\b/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "View QA gate latch repair" }).click();
  const detail = page.getByRole("dialog", { name: "QA gate latch repair" });
  await expect(detail).toContainText(displayDate(yesterday));
  await expect(detail.getByText("Overdue", { exact: true })).toBeVisible();
  await detail.getByRole("button", { name: "Mark resolved" }).click();
  const resolve = page.getByRole("dialog", { name: "Resolve issue" });
  await resolve.getByRole("textbox", { name: "Resolution note" }).fill("Replaced the latch.");
  await resolve.getByRole("button", { name: "Mark resolved", exact: true }).click();
  await expect(resolve).toBeHidden();
  await expect(detail).toContainText("Replaced the latch.");
  await expect(detail.getByText("Overdue", { exact: true })).toHaveCount(0);
  await expect(register.getByText("Overdue", { exact: true })).toHaveCount(0);
  const resolved = await ownerClient.from("site_issues").select("*").eq("id", saved.data!.id).single();
  expect(resolved.data).toMatchObject({ status: "resolved", resolved_by: owner.ownerId, resolved_by_name: "Issue follow-up QA",
    resolved_date: today(), resolution_notes: "Replaced the latch." });
  expect(resolved.data!.resolved_at).toBeTruthy();
  await detail.locator(".record-view-actions").getByRole("button", { name: "Close" }).click();
  await openTab.click();
  await expect(emptyTitle).toHaveText("No open issues");
  await search.fill("unmatched issue");
  await expect(emptyTitle).toHaveText("No matching records");
  await search.clear();
  await expect(emptyTitle).toHaveText("No open issues");
  await setReportingPreset(page, "Today");
  await expect(emptyTitle).toHaveText("No open issues for this period");
  await search.fill("unmatched issue");
  await expect(emptyTitle).toHaveText("No matching records");
  await otherContext.close();
});

test("a failed second batch save can retry without duplicating the first entry", async ({ page }) => {
  const owner = await createLocalOwnerFixture(page, "Machinery batch QA");
  const client = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await client.auth.signInWithPassword({ email: owner.email, password: owner.password })).error).toBeNull();
  const fleet = await client.from("machines").insert([
    { project_id: owner.siteId, organization_id: owner.organizationId, name: "QA Crane", type: "Crane", meter_unit: "Hours" },
    { project_id: owner.siteId, organization_id: owner.organizationId, name: "QA Truck", type: "Truck", meter_unit: "Kilometres" },
  ]);
  expect(fleet.error).toBeNull();
  let writes = 0;
  await page.route("**/rest/v1/default_tracking_entries**", async route => {
    if (route.request().method() === "POST" && ++writes === 2) {
      await route.fulfill({ status: 503, json: { message: "Temporary QA write failure" } });
      return;
    }
    await route.continue();
  });
  await page.goto("/daily-machinery-usage?period=All+time");
  await page.getByRole("button", { name: "Record multiple machines", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Record daily machinery usage" });
  for (const [name, opening, closing] of [["QA Crane", "21.2", "23.5"], ["QA Truck", "100", "125.5"]]) {
    const row = form.locator(".daily-batch-row").filter({ hasText: name });
    await row.getByRole("spinbutton", { name: /Opening meter/ }).fill(opening);
    await row.getByRole("spinbutton", { name: /Closing meter/ }).fill(closing);
  }
  await form.getByRole("button", { name: "Save 2 records" }).click();
  await expect(form.getByText(/1 saved.*retry the remaining rows/)).toBeVisible();
  await expect(form.getByText("Saved in this batch")).toBeVisible();
  await expect(form.locator(".daily-batch-row").filter({ hasText: "QA Truck" }).getByRole("spinbutton", { name: /Closing meter/ })).toHaveValue("125.5");
  await form.getByRole("button", { name: "Save 1 record" }).click();
  await expect(form).toBeHidden();
  await page.reload();
  await expect(page.locator(".machinery-usage-records-table tbody tr")).toHaveCount(2);
  await expect(page.locator(".machinery-usage-records-table")).toContainText("2.3 h");
  await expect(page.locator(".machinery-usage-records-table")).toContainText("25.5 km");
  expect(writes).toBe(3);
});
