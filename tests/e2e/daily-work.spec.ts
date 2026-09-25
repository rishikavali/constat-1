import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";
import { login } from "./helpers";

const localSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const localServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

function assertDisposableLocalEnvironment() {
  const url = new URL(localSupabaseUrl);
  if (
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.protocol !== "http:" ||
    !localServiceRoleKey
  )
    throw new Error(
      "Phase 5 browser tests require the disposable local Supabase stack.",
    );
}

async function registerOwner(
  page: Page,
  email: string,
  username: string,
  password: string,
  suffix: string,
) {
  await page.goto("/signup");
  await page.getByLabel("Full Name").fill("Phase Five Daily Work Owner");
  await page.getByLabel("Email Address").fill(email);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: false }).first().fill(password);
  await page.getByLabel("Confirm Password").fill(password);
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page).toHaveURL(/onboarding\/company$/);
  await page.getByLabel("Company name").fill(`Phase Five ${suffix}`);
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page).toHaveURL(/projects$/);
}

async function createProject(page: Page, name: string, site: string) {
  await page.goto("/projects");
  await page.getByRole("button", { name: "Add project" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name").fill(name);
  await dialog.getByLabel("Site name").fill(site);
  await dialog.getByLabel("Location").fill("Pune");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog).toHaveCount(0);
  return page.getByLabel("Current project").inputValue();
}

async function addWorkEntry(
  page: Page,
  description: string,
  quantity = "12.5",
) {
  await page.getByRole("button", { name: "Add Work Entry" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save work entry" }).click();
  await expect(dialog.getByText("This field is required.")).toBeVisible();
  await dialog.getByLabel("Activity").selectOption({ label: "Earthwork" });
  await expect(dialog.getByLabel("Unit")).toHaveValue("m³");
  await dialog.getByLabel("Quantity").fill(quantity);
  await dialog.getByLabel("Location").fill("Pier A");
  await dialog.getByLabel("Description").fill(description);
  await dialog.getByLabel("Status").selectOption("Completed");
  return dialog;
}

test("authenticated Daily Work is cloud-backed, project-scoped and visible on the dashboard", async ({
  page,
}) => {
  test.setTimeout(120000);
  assertDisposableLocalEnvironment();
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const ownerEmail = `phase5-owner-${suffix}@example.test`;
  const employeeEmail = `phase5-employee-${suffix}@example.test`;
  const ownerUsername = `phase5_owner_${suffix.replace("-", "_")}`.slice(0, 40);
  const password = "Test@1234";
  const cloudDescription = `Cloud footing ${suffix}`;
  const employeeDescription = `Employee correction ${suffix}`;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const unexpectedServerErrors: string[] = [];
  const expectedClientErrors: string[] = [];
  const expectedReadErrors: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (
      response.status() === 400 &&
      response.request().method() === "GET" &&
      response.url().includes("/work_logs")
    )
      expectedReadErrors.push(`${response.status()} work_logs`);
    else if (response.status() >= 500)
      unexpectedServerErrors.push(`${response.status()} ${response.url()}`);
    if (
      response.status() === 400 &&
      response.request().method() !== "GET" &&
      response.url().includes("/work_logs")
    )
      expectedClientErrors.push(`${response.status()} work_logs`);
  });

  await registerOwner(
    page,
    ownerEmail,
    ownerUsername,
    password,
    suffix,
  );

  const northProjectId = await createProject(
    page,
    `North Bridge ${suffix}`,
    "North bank",
  );
  await page.goto("/work");
  await expect(page.getByText("No work entries found.")).toBeVisible();

  let releaseInitialLoad: (() => void) | undefined;
  const initialLoad = new Promise<void>((resolve) => {
    releaseInitialLoad = resolve;
  });
  await page.route(/\/rest\/v1\/(work_activities|work_logs)/, async (route) => {
    if (route.request().method() === "GET") await initialLoad;
    await route.continue();
  });
  await page.reload();
  await expect(page.getByText("Loading Daily Work…")).toBeVisible();
  releaseInitialLoad?.();
  await expect(page.getByText("No work entries found.")).toBeVisible();
  await page.unroute(/\/rest\/v1\/(work_activities|work_logs)/);
  await page.getByRole("button", { name: "Load default work activities" }).click();
  await expect(page.getByRole("button", { name: "Add Work Entry" })).toBeEnabled();

  await page.getByRole("tab", { name: "Activity types" }).click();
  await expect(page.locator("tbody")).toContainText("Earthwork");
  await expect(page.locator("tbody")).toContainText("Blasting");
  await page.getByRole("button", { name: "Add Activity Type" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Activity name").fill("Waterproofing");
  await dialog.getByLabel("Default unit").fill("m²");
  await dialog.getByRole("button", { name: "Save activity" }).click();
  await expect(dialog).toHaveCount(0);
  const waterproofing = page.locator("tbody tr").filter({ hasText: "Waterproofing" });
  await waterproofing.getByRole("button", { name: "Edit record" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Activity name").fill("Waterproofing works");
  await dialog.getByLabel("Status").selectOption("Inactive");
  await dialog.getByRole("button", { name: "Save activity" }).click();
  await expect(page.locator("tbody")).toContainText("Waterproofing works");
  await expect(page.locator("tbody")).toContainText("Inactive");

  await page.getByRole("tab", { name: "Work log" }).click();
  dialog = await addWorkEntry(page, cloudDescription);
  let insertRequests = 0;
  let releaseInsert: (() => void) | undefined;
  const insertGate = new Promise<void>((resolve) => {
    releaseInsert = resolve;
  });
  await page.route("**/rest/v1/work_logs*", async (route) => {
    if (route.request().method() === "POST") {
      insertRequests += 1;
      await insertGate;
    }
    await route.continue();
  });
  const saveButton = dialog.getByRole("button", { name: "Save work entry" });
  await saveButton.evaluate((button) => {
    const submitButton = button as HTMLButtonElement;
    submitButton.click();
    submitButton.click();
  });
  await expect.poll(() => insertRequests).toBe(1);
  releaseInsert?.();
  await expect(dialog).toHaveCount(0);
  await page.unroute("**/rest/v1/work_logs*");
  expect(insertRequests).toBe(1);
  await expect(page.locator("tbody")).toContainText(cloudDescription);

  const localStorageDump = await page.evaluate(() =>
    Object.values(localStorage).join("\n"),
  );
  expect(localStorageDump).not.toContain(cloudDescription);
  await page.reload();
  await expect(page.locator("tbody")).toContainText(cloudDescription);

  await page.getByRole("button", { name: "Edit record" }).first().click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Description").fill(`${cloudDescription} updated`);
  let failedOnce = false;
  await page.route("**/rest/v1/work_logs*", async (route) => {
    if (!failedOnce && route.request().method() === "PATCH") {
      failedOnce = true;
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          code: "PHASE5_TEST",
          message: "Deliberate local test failure.",
        }),
      });
      return;
    }
    await route.continue();
  });
  await dialog.getByRole("button", { name: "Save work entry" }).click();
  await expect(
    dialog.getByText("Daily Work could not be saved. Please try again."),
  ).toBeVisible();
  await page.unroute("**/rest/v1/work_logs*");
  await dialog.getByRole("button", { name: "Save work entry" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("tbody")).toContainText(`${cloudDescription} updated`);

  let releaseFailedRead: (() => void) | undefined;
  const failedReadGate = new Promise<void>((resolve) => {
    releaseFailedRead = resolve;
  });
  let failWorkLogReads = true;
  await page.route("**/rest/v1/work_logs*", async (route) => {
    if (failWorkLogReads && route.request().method() === "GET") {
      await failedReadGate;
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          code: "PHASE5_READ_TEST",
          message: "Deliberate local read failure.",
        }),
      });
      return;
    }
    await route.continue();
  });
  await page.goto("/dashboard");
  const workSummary = page.locator(".stat").filter({ hasText: "Work activities" });
  await expect(workSummary).toContainText("Loading Daily Work…");
  await expect(workSummary.locator("strong")).toHaveText("—");
  releaseFailedRead?.();
  await expect(workSummary).toContainText("Daily Work unavailable");
  await expect(
    page.getByText(
      "Daily Work could not be loaded. Other dashboard summaries remain available.",
    ),
  ).toBeVisible();
  failWorkLogReads = false;
  await expect(page.getByText("Site expenses")).toBeVisible();
  await page.getByRole("button", { name: /Consumption breakdown/ }).click();
  await expect(
    page.getByText("Daily Work unavailable. Retry the work summary above."),
  ).toBeVisible();
  await expect(page.getByText("No work in this period.")).toHaveCount(0);
  await page.getByRole("button", { name: "Retry Daily Work" }).click();
  await expect(workSummary.locator("strong")).toHaveText("1");
  await expect(page.getByText(`${cloudDescription} updated`, { exact: true })).toBeVisible();
  await page.unroute("**/rest/v1/work_logs*");

  const admin = createClient<Database>(localSupabaseUrl, localServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const projectResult = await admin
    .from("projects")
    .select("organization_id")
    .eq("id", northProjectId)
    .single();
  expect(projectResult.error).toBeNull();
  const employeeResult = await admin.auth.admin.createUser({
    email: employeeEmail,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: "Phase Five Daily Work Employee",
      username: `phase5_employee_${suffix.replace("-", "_")}`.slice(0, 40),
    },
  });
  expect(employeeResult.error).toBeNull();
  const employeeId = employeeResult.data.user?.id;
  const organizationId = projectResult.data?.organization_id;
  expect(employeeId).toBeTruthy();
  expect(organizationId).toBeTruthy();
  const employeeMembership = await admin.from("organization_memberships").insert({
    organization_id: organizationId!,
    profile_id: employeeId!,
    role: "employee",
    status: "approved",
    approved_at: new Date().toISOString(),
  });
  expect(employeeMembership.error).toBeNull();
  const projectMembership = await admin.from("project_memberships").insert({
    organization_id: organizationId!,
    project_id: northProjectId,
    profile_id: employeeId!,
    status: "active",
  });
  expect(projectMembership.error).toBeNull();

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, employeeEmail, password);
  await page.goto("/work");
  await page.getByRole("tab", { name: "Activity types" }).click();
  await expect(page.getByText(/configuration is read-only/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Activity Type" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit record" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete record" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Work log" }).click();
  dialog = await addWorkEntry(page, employeeDescription, "3");
  await dialog.getByRole("button", { name: "Save work entry" }).click();
  await expect(page.locator("tbody")).toContainText(employeeDescription);
  const employeeRow = page.locator("tbody tr").filter({ hasText: employeeDescription });
  await employeeRow.getByRole("button", { name: "Edit record" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Description").fill(`${employeeDescription} updated`);
  await dialog.getByRole("button", { name: "Save work entry" }).click();
  await expect(page.locator("tbody")).toContainText(`${employeeDescription} updated`);
  await page
    .locator("tbody tr")
    .filter({ hasText: `${employeeDescription} updated` })
    .getByRole("button", { name: "Delete record" })
    .click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.locator("tbody")).not.toContainText(employeeDescription);

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, ownerEmail, password);
  await page.goto("/work");
  await expect(page.locator("tbody")).toContainText(`${cloudDescription} updated`);

  const southProjectId = await createProject(
    page,
    `South Road ${suffix}`,
    "South section",
  );
  expect(southProjectId).not.toBe(northProjectId);
  let releaseProjectLoad: (() => void) | undefined;
  const projectLoad = new Promise<void>((resolve) => {
    releaseProjectLoad = resolve;
  });
  await page.route(/\/rest\/v1\/(work_activities|work_logs)(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "GET") await projectLoad;
    await route.continue();
  });
  await page.goto("/dashboard");
  await expect(page.getByText("Loading Daily Work…")).toBeVisible();
  await expect(page.getByText(`${cloudDescription} updated`)).toHaveCount(0);
  releaseProjectLoad?.();
  await expect(
    page.locator(".stat").filter({ hasText: "Work activities" }).locator("strong"),
  ).toHaveText("0");
  await page.getByRole("button", { name: /Consumption breakdown/ }).click();
  await expect(page.getByText("No work in this period.")).toBeVisible();
  await expect(page.getByText(`${cloudDescription} updated`)).toHaveCount(0);
  await page.unroute(/\/rest\/v1\/(work_activities|work_logs)(?:\?.*)?$/);
  await page.getByLabel("Current project").selectOption(northProjectId);
  await expect(
    page.locator(".stat").filter({ hasText: "Work activities" }).locator("strong"),
  ).toHaveText("1");
  await page.getByRole("button", { name: /Consumption breakdown/ }).click();
  await expect(page.getByText(`${cloudDescription} updated`, { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page);
  await page.goto("/work");
  await expect(page.getByText(`${cloudDescription} updated`)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Daily Work" })).toBeVisible();
  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, ownerEmail, password);
  await page.goto("/work");
  await expect(page.locator("tbody")).toContainText(`${cloudDescription} updated`);
  await page
    .locator("tbody tr")
    .filter({ hasText: `${cloudDescription} updated` })
    .getByRole("button", { name: "Delete record" })
    .click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText(cloudDescription, { exact: false })).toHaveCount(0);

  expect(pageErrors).toEqual([]);
  expect(unexpectedServerErrors).toEqual([]);
  expect(expectedClientErrors).toEqual(["400 work_logs"]);
  expect(expectedReadErrors.length).toBeGreaterThanOrEqual(1);
  expect(new Set(expectedReadErrors)).toEqual(new Set(["400 work_logs"]));
  expect(
    consoleErrors.filter(
      (message) =>
        !message.includes("status of 400") &&
        !message.includes("400 (Bad Request)") &&
        !message.includes("status of 503") &&
        !message.includes("503 (Service Unavailable)"),
    ),
  ).toEqual([]);
});
