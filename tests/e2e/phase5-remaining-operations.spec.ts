import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";
import { login } from "./helpers";
import { createLegacyLocalProject } from "./legacy-project-fixture";
import { createLocalOwnerFixture } from "./local-owner-fixture";

const localSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const localServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const photoFixture = path.resolve("public/images/demo-earth-work.jpg");

function assertDisposableLocalEnvironment() {
  const url = new URL(localSupabaseUrl);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    !localServiceRoleKey
  )
    throw new Error(
      "Remaining Phase 5 browser tests require disposable local Supabase.",
    );
}

async function registerOwner(
  page: Page,
  email: string,
  username: string,
  password: string,
  suffix: string,
) {
  void username;
  await createLocalOwnerFixture(page, `Operations ${suffix}`, { email, password });
  await page.goto("/my-sites");
}

async function createProject(page: Page, name: string, site: string) {
  return createLegacyLocalProject(page, name, site);
}

async function openAdd(page: Page, name: string) {
  await page.getByRole("button", { name }).first().click({ timeout: 10000 });
  return page.getByRole("dialog");
}

test("remaining Phase 5 operations are cloud-backed, isolated, recoverable and role-safe", async ({
  page,
}) => {
  test.setTimeout(240000);
  page.setDefaultTimeout(10000);
  assertDisposableLocalEnvironment();
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const ownerEmail = `operations-owner-${suffix}@example.test`;
  const employeeEmail = `operations-employee-${suffix}@example.test`;
  const password = "Test@1234";
  const northName = `Operations North ${suffix}`;
  const southName = `Operations South ${suffix}`;
  const uniqueEmployee = `Engineer ${suffix}`;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];
  const expectedFailures: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (
      response.status() === 400 &&
      response.url().includes("technical_employees")
    )
      expectedFailures.push("workforce read");
    else if (response.status() >= 500)
      serverErrors.push(`${response.status()} ${response.url()}`);
  });

  await registerOwner(
    page,
    ownerEmail,
    `operations_owner_${suffix.replace("-", "_")}`.slice(0, 40),
    password,
    suffix,
  );
  const northProjectId = await createProject(page, northName, "North site");

  await page.goto("/machinery");
  let dialog = await openAdd(page, "Add machine");
  await dialog.getByLabel("Machine name").fill(`Excavator ${suffix}`);
  await dialog.getByLabel("Machine type").fill("Excavator");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog).toHaveCount(0);

  await page.goto("/employees");
  dialog = await openAdd(page, "Add Employee");
  await dialog.getByLabel("Name").fill(uniqueEmployee);
  await dialog.getByLabel("Designation").fill("Site Engineer");
  await dialog.getByLabel("Employee code").fill("ENG-1");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator("tbody")).toContainText(uniqueEmployee);

  await page.goto("/attendance");
  await page.getByRole("button", { name: "Mark attendance" }).first().click();
  await page.getByRole("button", { name: "Present", exact: true }).click();
  await page.getByRole("button", { name: "Save attendance" }).click();
  await expect(page.getByText(/Attendance saved/)).toBeVisible();

  await page.goto("/labour");
  dialog = await openAdd(page, "Add Labour Count / Day");
  await dialog.getByLabel("Labourers present").fill("42");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator("tbody")).toContainText("42");

  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Add work item" }).click();
  dialog = page.getByRole("dialog", { name: "Add work item" });
  await dialog.getByLabel("Description of work").fill(`Water used ${suffix}`);
  await dialog.getByLabel("Unit").selectOption("custom");
  await dialog.getByLabel("Custom unit").fill("L");
  await dialog.getByRole("button", { name: "Save work item" }).click();
  await page.goto("/work-log");
  await page.locator(".work-sheet-table").getByRole("link", { name: `Water used ${suffix}` }).click();
  await expect(page).toHaveURL(/\/custom-tracking\/[0-9a-f-]+$/);
  const waterMetricId = new URL(page.url()).pathname.split("/").at(-1)!;
  await page.getByRole("button", { name: "Add entry" }).first().click();
  dialog = page.getByRole("dialog", { name: `Add Water used ${suffix} entry` });
  await dialog.getByLabel("Quantity executed (L)").fill("225");
  await dialog.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByText("225 L").first()).toBeVisible();

  await page.goto("/materials");
  dialog = await openAdd(page, "Add Material Transaction");
  await dialog.getByLabel("Material").selectOption("Cement");
  await dialog.getByLabel("Transaction type").selectOption("Received");
  await dialog.getByLabel(/Quantity/).fill("20");
  await dialog.getByRole("button", { name: "Save record" }).click();
  dialog = await openAdd(page, "Add Material Transaction");
  await dialog.getByLabel("Material").selectOption("Cement");
  await dialog.getByLabel("Transaction type").selectOption("Consumed");
  await dialog.getByLabel(/Quantity/).fill("5");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await page.goto("/inventory");
  await expect(page.locator("tbody tr").filter({ hasText: "Cement" })).toContainText(
    "15",
  );

  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Add work item" }).click();
  dialog = page.getByRole("dialog", { name: "Add work item" });
  await dialog.getByLabel("Description of work").fill(`Concrete ${suffix}`);
  await dialog.getByLabel("Unit").selectOption("m³");
  await dialog.getByRole("button", { name: "Save work item" }).click();
  await page.goto("/work-log");
  await page.locator(".work-sheet-table").getByRole("link", { name: `Concrete ${suffix}` }).click();
  await page.getByRole("button", { name: "Add entry" }).first().click();
  dialog = page.getByRole("dialog", { name: `Add Concrete ${suffix} entry` });
  await dialog.getByLabel("Quantity executed (m³)").fill("8.5");
  await dialog.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByText("8.5 m³").first()).toBeVisible();

  await page.goto("/stores");
  await page.getByRole("tab", { name: "Inventory" }).click();
  dialog = await openAdd(page, "Add Store Item");
  await dialog.getByLabel("Item name").fill(`Concrete vibrator ${suffix}`);
  await dialog.getByLabel("Total owned quantity").fill("2");
  await dialog.getByLabel("Unit").fill("Nos");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("tab", { name: "Daily usage" }).click();
  dialog = await openAdd(page, "Add Store Usage");
  await dialog.getByLabel("Store item").selectOption({ index: 1 });
  await dialog.getByLabel("Used today?").selectOption("Yes");
  await dialog.getByLabel("Quantity used").fill("1");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator("tbody")).toContainText("Yes");

  await page.goto("/accounts");
  await page.getByRole("tab", { name: "Categories" }).click();
  await expect(page.getByRole("heading", { name: "No categories yet" })).toBeVisible();
  await page.getByRole("button", { name: "Add category" }).click();
  dialog = page.getByRole("dialog", { name: "Add Category" });
  await dialog.getByLabel("Category name").fill("Site Expense");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator("tbody")).toContainText("Site Expense");
  await page.getByRole("tab", { name: "Expenses" }).click();
  dialog = await openAdd(page, "Add Expense");
  await dialog.getByLabel("Category").selectOption({ label: "Site Expense" });
  await dialog.getByLabel("Description").fill(`Site purchase ${suffix}`);
  await dialog.getByLabel("Amount (₹)").fill("1200");
  await dialog.getByLabel("Payment mode").selectOption("Cash");
  await dialog.getByLabel("Paid to / received from").fill("Test supplier");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator("tbody")).toContainText("SITE-0001");

  await page.goto("/diesel");
  dialog = await openAdd(page, "Add Diesel Entry");
  await dialog.getByLabel("Machine").selectOption({ index: 1 });
  await dialog.getByLabel("Diesel filled (L)").fill("25");
  await dialog.getByLabel("Cost per litre (₹)").fill("92");
  await dialog.getByLabel("Meter reading").fill("1300");
  await dialog.getByLabel("Meter photo").setInputFiles(photoFixture);
  await dialog.getByLabel("Diesel bill photo").setInputFiles(photoFixture);
  await expect(dialog.getByText(/Processing photo/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save record" }).click();
  const dieselLogTable = page.locator("tbody").first();
  await expect(dieselLogTable).toContainText("25 L");
  await expect(dieselLogTable.locator(".photo-button img").first()).toBeVisible();

  await page.goto("/issues");
  dialog = await openAdd(page, "Add Site Issue");
  await dialog.getByLabel("Issue type").selectOption("Machinery Breakdown");
  await dialog.getByLabel("Title").fill(`Hydraulic hose ${suffix}`);
  await dialog.getByLabel("Description").fill("Leak inspected");
  await dialog.getByLabel("Severity").selectOption("High");
  await dialog.getByLabel("Status").selectOption("Open");
  await dialog.getByLabel("Related machine").selectOption({ index: 1 });
  await dialog.getByLabel("Photo").setInputFiles(photoFixture);
  await expect(dialog.getByText(/Processing photo/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator("tbody")).toContainText(`Hydraulic hose ${suffix}`);

  const localDump = await page.evaluate(() => Object.values(localStorage).join("\n"));
  expect(localDump).not.toContain(uniqueEmployee);
  expect(localDump).not.toContain(`Hydraulic hose ${suffix}`);

  await page.goto("/dashboard");
  const coreTotals = page.getByRole("region", { name: "Workforce and diesel totals" });
  await expect(coreTotals.getByRole("link", { name: /Diesel filled/ })).toContainText("25");
  await expect(coreTotals.getByRole("link", { name: /Employees present/ })).toContainText("1");
  await expect(coreTotals.getByRole("link", { name: /Labourers/ })).toContainText("42");
  await expect(page.getByRole("region", { name: "Work executed in period" })).toContainText(`Water used ${suffix}`);
  await expect(page.getByRole("region", { name: "Site expenses" })).toContainText("₹1,200");

  let failWorkforce = true;
  await page.route("**/rest/v1/technical_employees*", async (route) => {
    if (failWorkforce && route.request().method() === "GET") {
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ code: "PHASE5_TEST", message: "Temporary workforce failure." }),
      });
      return;
    }
    await route.continue();
  });
  await page.reload();
  await expect(page.getByText(/Workforce could not be loaded/).first()).toBeVisible();
  await expect(coreTotals.getByRole("link", { name: /Employees present/ })).toHaveCount(0);
  failWorkforce = false;
  await page.getByRole("button", { name: "Retry Workforce" }).click();
  await expect(coreTotals.getByRole("link", { name: /Employees present/ })).toContainText("1");
  await page.unroute("**/rest/v1/technical_employees*");

  const southProjectId = await createProject(page, southName, "South site");
  expect(southProjectId).not.toBe(northProjectId);
  await page.getByRole("combobox", { name: "Current project" }).first().selectOption(northProjectId);
  await page.goto("/machinery");
  await expect(page.locator("tbody")).toContainText(`Excavator ${suffix}`);
  let releaseMachinerySwitch: (() => void) | undefined;
  const machinerySwitchGate = new Promise<void>((resolve) => {
    releaseMachinerySwitch = resolve;
  });
  await page.route("**/rest/v1/machines*", async (route) => {
    if (route.request().method() === "GET") await machinerySwitchGate;
    await route.continue();
  });
  await page.getByRole("combobox", { name: "Current project" }).first().selectOption(southProjectId);
  await expect(page.getByText("Loading machinery…")).toBeVisible();
  await expect(page.getByText(`Excavator ${suffix}`)).toHaveCount(0);
  releaseMachinerySwitch?.();
  await expect(page.getByText("No entries yet.")).toBeVisible();
  await page.unroute("**/rest/v1/machines*");
  await page.getByRole("combobox", { name: "Current project" }).first().selectOption(northProjectId);
  await page.goto("/employees");
  await expect(page.locator("tbody")).toContainText(uniqueEmployee);
  let releaseSwitch: (() => void) | undefined;
  const switchGate = new Promise<void>((resolve) => {
    releaseSwitch = resolve;
  });
  await page.route("**/rest/v1/technical_employees*", async (route) => {
    if (route.request().method() === "GET") await switchGate;
    await route.continue();
  });
  await page.getByRole("combobox", { name: "Current project" }).first().selectOption(southProjectId);
  await expect(page.getByText("Loading workforce…")).toBeVisible();
  await expect(page.getByText(uniqueEmployee)).toHaveCount(0);
  releaseSwitch?.();
  await expect(page.getByText("No entries yet.")).toBeVisible();
  await page.unroute("**/rest/v1/technical_employees*");
  await page.getByRole("combobox", { name: "Current project" }).first().selectOption(northProjectId);
  await expect(page.locator("tbody")).toContainText(uniqueEmployee);
  await page.reload();
  await expect(page.locator("tbody")).toContainText(uniqueEmployee);

  await page.goto("/data");
  await expect(page).toHaveURL(/\/help\/about-your-data$/);
  await expect(page.getByRole("heading", { name: "About your data" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export All Data" })).toHaveCount(0);

  const admin = createClient<Database>(localSupabaseUrl, localServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const project = await admin
    .from("projects")
    .select("organization_id")
    .eq("id", northProjectId)
    .single();
  expect(project.error).toBeNull();
  expect((await admin.from("employee_invitations").insert({
    organization_id: project.data!.organization_id,
    invitee_email: employeeEmail,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  })).error).toBeNull();
  const employee = await admin.auth.admin.createUser({
    email: employeeEmail,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: "Phase Five Operations Employee",
      username: `operations_employee_${suffix.replace("-", "_")}`.slice(0, 40),
    },
  });
  expect(employee.error).toBeNull();
  const employeeId = employee.data.user?.id;
  const organizationId = project.data?.organization_id;
  expect(employeeId).toBeTruthy();
  expect(organizationId).toBeTruthy();
  expect(
    (
      await admin.from("organization_memberships").insert({
        organization_id: organizationId!,
        profile_id: employeeId!,
        role: "employee",
        status: "approved",
        approved_at: new Date().toISOString(),
      })
    ).error,
  ).toBeNull();
  const ownerClient = createClient<Database>(localSupabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  expect((await ownerClient.auth.signInWithPassword({ email: ownerEmail, password })).error).toBeNull();
  expect((await ownerClient.from("project_memberships").insert({
    organization_id: organizationId!, project_id: northProjectId, profile_id: employeeId!, status: "active",
    tracking_view_metric_ids: ["labour", `custom:${waterMetricId}`], tracking_metric_ids: ["labour"],
  })).error).toBeNull();

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, employeeEmail, password);
  await page.goto("/employees");
  await expect(page.getByRole("heading", { name: "Tracking metric unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Employee" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit record" })).toHaveCount(0);
  await page.goto("/labour");
  await page.getByRole("button", { name: /Actions for labour count \/ day/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Labourers present").fill("43");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("tbody")).toContainText("43");
  await page.goto(`/custom-tracking/${waterMetricId}`);
  await expect(page.locator("tbody")).toContainText("225");
  await expect(page.getByRole("button", { name: "Add entry" })).toHaveCount(0);
  await page.goto("/issues");
  await expect(page.getByRole("heading", { name: "Tracking metric unavailable" })).toBeVisible();
  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, ownerEmail, password);
  await page.goto("/issues");
  const issueRow = page
    .locator("tbody tr")
    .filter({ hasText: `Hydraulic hose ${suffix}` });
  await issueRow.getByRole("button", { name: /^Actions for issue/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(issueRow).toHaveCount(0);

  expect(pageErrors).toEqual([]);
  expect(serverErrors).toEqual([]);
  expect(expectedFailures.length).toBeGreaterThan(0);
  expect(expectedFailures.every((failure) => failure === "workforce read")).toBe(
    true,
  );
  expect(
    consoleErrors.filter(
      (message) =>
        !message.includes("400") && !message.includes("Bad Request"),
    ),
  ).toEqual([]);
});
