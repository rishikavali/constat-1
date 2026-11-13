import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";

test("registered machine records persist, stay site-scoped, and enforce employee read-only access", async ({ page, browser, baseURL }) => {
  const api = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  const app = new URL(baseURL ?? "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (api.origin !== "http://127.0.0.1:54321" ||
      !["localhost", "127.0.0.1"].includes(app.hostname) || app.port !== "3000" ||
      !serviceKey) throw new Error("Registered smoke test requires the disposable local stack on port 3000.");

  const admin = createClient<Database>(api.origin, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const suffix = randomUUID();
  const email = `qa-owner-${suffix}@example.test`;
  const password = `Local-${suffix}-Test1!`;
  const organization = await admin.from("organizations").insert({ name: `QA ${suffix}` }).select("id").single();
  expect(organization.error).toBeNull();
  const organizationId = organization.data!.id;
  expect((await admin.from("employee_invitations").insert({
    organization_id: organizationId, invitee_email: email,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  })).error).toBeNull();
  const user = await admin.auth.admin.createUser({
    email, password,
    user_metadata: { full_name: "Local QA Owner", username: `qa_${suffix.replaceAll("-", "").slice(0, 24)}` },
  });
  expect(user.error).toBeNull();
  const userId = user.data.user!.id;
  expect((await admin.auth.admin.updateUserById(userId, { email_confirm: true })).error).toBeNull();
  expect((await admin.from("organization_memberships").insert({
    organization_id: organizationId, profile_id: userId, role: "super_admin", status: "approved",
    approved_at: new Date().toISOString(),
  })).error).toBeNull();
  const project = await admin.from("projects").insert({
    organization_id: organizationId, name: "QA North", site_name: "QA North", location: "Test yard",
    start_date: "2026-11-01", requires_payment: false, created_by: userId,
  }).select("id").single();
  expect(project.error).toBeNull();

  await page.goto("/login");
  await page.getByRole("textbox", { name: /Email Address/ }).fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("combobox", { name: "Current project" })).toContainText("QA North");

  await page.goto("/machinery");
  await page.getByRole("button", { name: "Add Machine" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Machine name").fill("QA Excavator");
  await dialog.getByLabel("Machine type").fill("Excavator");
  await dialog.getByRole("button", { name: /Save/ }).click();
  await expect(page.getByRole("row", { name: /QA Excavator/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("row", { name: /QA Excavator/ })).toBeVisible();

  const row = page.getByRole("row", { name: /QA Excavator/ });
  await row.getByRole("button", { name: "View QA Excavator" }).click();
  await expect(page.getByRole("dialog")).toContainText("QA Excavator");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await row.getByRole("button", { name: "Actions for QA Excavator" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("dialog").getByLabel("Machine name").fill("QA Excavator Updated");
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("row", { name: /QA Excavator Updated/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("row", { name: /QA Excavator Updated/ })).toBeVisible();

  const secondProject = await admin.from("projects").insert({
    organization_id: organizationId, name: "QA South", site_name: "QA South", location: "Other test yard",
    start_date: "2026-11-01", requires_payment: false, created_by: userId,
  }).select("id").single();
  expect(secondProject.error).toBeNull();
  await page.reload();
  await page.getByRole("combobox", { name: "Current project" }).selectOption(secondProject.data!.id);
  await expect(page.getByRole("row", { name: /QA Excavator Updated/ })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Current project" }).selectOption(project.data!.id);
  await expect(page.getByRole("row", { name: /QA Excavator Updated/ })).toBeVisible();

  const employeeEmail = `qa-reader-${suffix}@example.test`;
  const employeePassword = `Reader-${suffix}-Test1!`;
  expect((await admin.from("employee_invitations").insert({
    organization_id: organizationId, invitee_email: employeeEmail,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  })).error).toBeNull();
  const employee = await admin.auth.admin.createUser({
    email: employeeEmail, password: employeePassword,
    user_metadata: { full_name: "Local QA Reader", username: `reader_${suffix.replaceAll("-", "").slice(0, 24)}` },
  });
  expect(employee.error).toBeNull();
  const employeeId = employee.data.user!.id;
  expect((await admin.auth.admin.updateUserById(employeeId, { email_confirm: true })).error).toBeNull();
  expect((await admin.from("organization_memberships").insert({
    organization_id: organizationId, profile_id: employeeId, role: "employee", status: "approved",
    approved_at: new Date().toISOString(),
  })).error).toBeNull();
  const ownerClient = createClient<Database>(api.origin, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  expect((await ownerClient.auth.signInWithPassword({ email, password })).error).toBeNull();
  expect((await ownerClient.from("project_memberships").insert([
    { organization_id: organizationId, project_id: project.data!.id, profile_id: employeeId,
      status: "active", tracking_view_metric_ids: ["machinery"], tracking_metric_ids: [] },
    { organization_id: organizationId, project_id: secondProject.data!.id, profile_id: employeeId,
      status: "active", tracking_view_metric_ids: [], tracking_metric_ids: [] },
  ])).error).toBeNull();
  const readerClient = createClient<Database>(api.origin, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  expect((await readerClient.auth.signInWithPassword({ email: employeeEmail, password: employeePassword })).error).toBeNull();
  const deniedWrite = await readerClient.from("machines").insert({
    organization_id: organizationId, project_id: project.data!.id,
    name: "Forbidden machine", type: "Excavator", status: "active",
  });
  expect(deniedWrite.error).not.toBeNull();
  const otherSiteRead = await readerClient.from("machines").select("id").eq("project_id", secondProject.data!.id);
  expect(otherSiteRead.error).toBeNull();
  expect(otherSiteRead.data).toEqual([]);
  const readerContext = await browser.newContext({ baseURL });
  const readerPage = await readerContext.newPage();
  await readerPage.goto("/login");
  await readerPage.getByRole("textbox", { name: /Email Address/ }).fill(employeeEmail);
  await readerPage.locator('input[name="password"]').fill(employeePassword);
  await readerPage.getByRole("button", { name: "Login", exact: true }).click();
  await expect(readerPage).toHaveURL(/\/dashboard$/);
  await readerPage.goto("/machinery");
  await expect(readerPage.getByRole("row", { name: /QA Excavator Updated/ })).toBeVisible();
  await expect(readerPage.getByRole("button", { name: "Add Machine" })).toHaveCount(0);
  await expect(readerPage.getByRole("button", { name: "Actions for QA Excavator Updated" })).toHaveCount(0);
  await readerPage.getByRole("combobox", { name: "Current project" }).selectOption(secondProject.data!.id);
  await expect(readerPage.getByRole("row", { name: /QA Excavator Updated/ })).toHaveCount(0);
  await readerContext.close();

  const updatedRow = page.getByRole("row", { name: /QA Excavator Updated/ });
  await updatedRow.getByRole("button", { name: "Actions for QA Excavator Updated" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("row", { name: /QA Excavator Updated/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("row", { name: /QA Excavator Updated/ })).toHaveCount(0);

  await page.goto("/my-sites");
  await page.getByRole("button", { name: "Manage site: QA North" }).click();
  await page.getByRole("menuitem", { name: "Complete site" }).click();
  const completion = page.getByRole("dialog", { name: "Complete QA North?" });
  await expect(completion.getByRole("button", { name: "Complete site" })).toBeEnabled();
  await completion.getByRole("button", { name: "Complete site" }).click();
  await expect(page.getByRole("tab", { name: /Completed 1/ })).toBeVisible();
  await page.getByRole("tab", { name: /Completed 1/ }).click();
  const completedSite = page.getByRole("row", { name: /QA North/ });
  await expect(completedSite).toContainText("Completed — read-only");
  await completedSite.getByRole("link", { name: "View history" }).click();
  await page.goto("/machinery");
  await expect(page.getByRole("button", { name: "Add Machine" })).toHaveCount(0);

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await page.goBack();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await page.goto("/machinery");
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
});
