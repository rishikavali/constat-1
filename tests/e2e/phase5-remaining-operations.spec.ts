import path from "node:path";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";
import { addWorkItem, login, openWorkEntry } from "./helpers";
import { createLegacyLocalProject } from "./legacy-project-fixture";
import { createConfirmedLocalUser, createLocalOwnerFixture } from "./local-owner-fixture";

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
  const admin = createClient<Database>(localSupabaseUrl, localServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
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
  const ownerClient = createClient<Database>(localSupabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  expect((await ownerClient.auth.signInWithPassword({ email: ownerEmail, password })).error).toBeNull();
  const northProjectId = await createProject(page, northName, "North site");

  await page.goto("/machinery");
  let dialog = await openAdd(page, "Add machine");
  await dialog.getByLabel("Machine name").fill(`Excavator ${suffix}`);
  await dialog.getByLabel("Machine type").fill("Excavator");
  await dialog.getByRole("button", { name: "Save machine" }).click();
  await expect(dialog).toHaveCount(0);

  await page.goto("/employees");
  dialog = await openAdd(page, "Add technical employee");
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
  dialog = await openAdd(page, "Record labour count");
  await dialog.getByLabel("Zone 1 description").fill("General crew");
  await dialog.getByLabel("Zone 1 labourers").fill("42");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator("tbody")).toContainText("42");

  await page.goto("/work-log");
  const water = `Water used ${suffix}`;
  const concrete = `Concrete ${suffix}`;
  for (const [item, unit, quantity] of [[water, "L", "225"], [concrete, "m³", "8.5"]]) {
    await addWorkItem(page, item, unit, unit === "L");
    dialog = await openWorkEntry(page, item);
    await dialog.getByLabel(`Quantity executed (${unit})`).fill(quantity);
    await dialog.getByRole("button", { name: "Save entry" }).click();
    const row = page.getByRole("row", { name: new RegExp(item) });
    await expect(row.getByRole("cell", { name: quantity, exact: true })).toBeVisible();
    await expect(row.getByRole("cell", { name: unit, exact: true })).toBeVisible();
  }
  await page.goto("/work-activities");
  const waterLink = page.getByRole("region", { name: "Work Sheet", exact: true }).getByRole("link", { name: water, exact: true });
  const waterMetricId = new URL((await waterLink.getAttribute("href"))!, page.url()).searchParams.get("item");
  expect(waterMetricId).toMatch(/^[0-9a-f-]+$/);

  await page.goto("/tracking-groups/Materials");
  dialog = await openAdd(page, "Add material");
  await dialog.getByLabel("Material name").fill("QA Cement");
  await dialog.getByRole("combobox", { name: /^Unit/ }).selectOption("tonnes");
  await dialog.getByRole("button", { name: "Add material", exact: true }).click();
  await page.getByRole("region", { name: "QA Cement", exact: true }).getByRole("link", { name: "QA Cement", exact: true }).click();
  for (const [direction, quantity] of [["Received", "20"], ["Consumed", "5"]]) {
    dialog = await openAdd(page, "Add entry");
    await dialog.getByLabel("Transaction type").selectOption(direction);
    await dialog.getByLabel(/Quantity/).fill(quantity);
    await dialog.getByRole("button", { name: "Save record" }).click();
    await expect(dialog).toBeHidden();
  }
  await page.goto("/dashboard");
  await expect(page.getByRole("region", { name: "Material inventory", exact: true })
    .getByRole("row", { name: /QA Cement/ }).getByRole("cell").nth(3)).toHaveText("15");

  await page.goto("/stores");
  dialog = await openAdd(page, "Add item");
  const vibrator = `Concrete vibrator ${suffix}`;
  await dialog.getByLabel("Item name").fill(vibrator);
  await dialog.getByRole("button", { name: "Add item", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("tab", { name: "Usage", exact: true }).click();
  dialog = await openAdd(page, "Record usage");
  await dialog.getByRole("combobox", { name: /^Item/ }).selectOption({ label: vibrator });
  await dialog.getByRole("combobox", { name: /^Usage/ }).selectOption("Yes");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(page.getByRole("row", { name: new RegExp(vibrator) })).toContainText("Used");

  await page.goto("/accounts");
  dialog = await openAdd(page, "Record expense");
  await dialog.getByLabel("Description").fill(`Site purchase ${suffix}`);
  await dialog.getByLabel("Amount (₹)").fill("1200");
  await expect(dialog.getByRole("button", { name: "Save expense" })).toBeDisabled();
  await dialog.getByLabel("Bill photo or PDF", { exact: true }).setInputFiles(photoFixture);
  await dialog.getByRole("button", { name: "Save expense" }).click();
  await page.getByRole("button", { name: "View expense SITE-0001" }).click();
  await expect(page.getByRole("dialog")).toContainText("SITE-0001");
  const expense = page.getByRole("dialog", { name: /^Expense ·/ });
  await expense.getByRole("button", { name: "Open expense bill" }).click();
  const receipt = page.getByRole("dialog", { name: "Expense bill" });
  await expect(receipt.getByAltText("Expense bill")).toBeVisible();
  await receipt.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();

  await page.goto("/diesel");
  dialog = await openAdd(page, "Record diesel");
  await dialog.getByLabel("Machine").selectOption({ index: 1 });
  await dialog.getByLabel("Quantity (L)").fill("25");
  await dialog.getByLabel("Rate (₹/L)").fill("92");
  await dialog.getByLabel("Meter reading").fill("1300");
  await expect(dialog.locator('input[type="file"]')).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save diesel" }).click();
  const diesel = page.getByRole("row").filter({ hasText: "25 L" });
  await expect(diesel).toContainText("₹2,300");
  const image = await readFile(photoFixture);
  const savedDiesel = await admin.from("diesel_logs").select("id,organization_id").eq("project_id", northProjectId).single();
  expect(savedDiesel.error).toBeNull();
  // Older clients populated these objects. Use the authenticated uploader
  // so the fixture still passes the production media ownership rules.
  const media = ownerClient.storage.from("constat-private-media");
  const dieselPath = `${savedDiesel.data!.organization_id}/${northProjectId}/diesel/${savedDiesel.data!.id}`;
  const meterPhoto = `${dieselPath}/meter.jpg`;
  const billPhoto = `${dieselPath}/bill.jpg`;
  for (const object of [meterPhoto, billPhoto])
    expect((await media.upload(object, image, { contentType: "image/jpeg" })).error).toBeNull();
  expect((await ownerClient.from("diesel_logs").update({ meter_photo: meterPhoto, bill_photo: billPhoto })
    .eq("project_id", northProjectId).eq("id", savedDiesel.data!.id)).error).toBeNull();
  await page.reload();
  await diesel.getByRole("button", { name: /^View diesel entry/ }).click();
  dialog = page.getByRole("dialog", { name: /^Diesel entry ·/ });
  await expect(dialog.getByAltText("Saved meter photo")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Open diesel bill" })).toBeVisible();

  await page.goto("/issues");
  dialog = await openAdd(page, "Report issue");
  const issue = `Hydraulic hose ${suffix}`;
  await dialog.getByRole("textbox", { name: /^Issue/ }).fill(issue);
  await dialog.getByLabel("Details").fill("Leak inspected");
  await dialog.getByRole("button", { name: "Report issue", exact: true }).click();
  const issueRow = page.getByRole("row", { name: new RegExp(issue) });
  await expect(issueRow).toBeVisible();
  const savedIssue = await admin.from("site_issues").select("id,organization_id")
    .eq("project_id", northProjectId).eq("title", issue).single();
  expect(savedIssue.error).toBeNull();
  const issuePhoto = `${savedIssue.data!.organization_id}/${northProjectId}/issues/${savedIssue.data!.id}/inspection.jpg`;
  expect((await media.upload(issuePhoto, image, { contentType: "image/jpeg" })).error).toBeNull();
  expect((await ownerClient.from("site_issues").update({ photo: issuePhoto })
    .eq("project_id", northProjectId).eq("id", savedIssue.data!.id)).error).toBeNull();
  await page.reload();
  await issueRow.getByRole("button", { name: /^View / }).click();
  await expect(page.getByRole("dialog")).toContainText("Leak inspected");
  await expect(page.getByRole("dialog").getByAltText(`Attachment for ${issue}`)).toBeVisible();

  const localDump = await page.evaluate(() => Object.values(localStorage).join("\n"));
  expect(localDump).not.toContain(uniqueEmployee);
  expect(localDump).not.toContain(`Hydraulic hose ${suffix}`);

  await page.goto("/dashboard");
  const coreTotals = page.getByRole("region", { name: "Workforce and diesel totals" });
  await expect(coreTotals.getByRole("region", { name: "Diesel filled", exact: true })).toContainText("25");
  await expect(coreTotals.getByRole("region", { name: "Employees present", exact: true })).toContainText("1");
  await expect(coreTotals.getByRole("region", { name: "Labourers", exact: true })).toContainText("42");
  await expect(page.getByRole("region", { name: "Total work done" })).toContainText(`Water used ${suffix}`);
  await expect(coreTotals.getByRole("region", { name: "Diesel cost", exact: true })).toContainText("₹2,300");
  await expect(page.getByRole("region", { name: "Recorded daily expenses" })).toContainText("₹1,200");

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
  await expect(coreTotals.getByRole("region", { name: "Employees present", exact: true })).toHaveCount(0);
  failWorkforce = false;
  await page.getByRole("button", { name: "Retry Workforce" }).click();
  await expect(coreTotals.getByRole("region", { name: "Employees present", exact: true })).toContainText("1");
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
  try {
    await page.getByRole("combobox", { name: "Current project" }).first().selectOption(southProjectId);
    await expect(page.getByText("Loading machinery…")).toBeVisible();
    await expect(page.getByText(`Excavator ${suffix}`)).toHaveCount(0);
  } finally {
    releaseMachinerySwitch?.();
  }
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
  try {
    await page.getByRole("combobox", { name: "Current project" }).first().selectOption(southProjectId);
    await expect(page.getByText("Loading workforce…")).toBeVisible();
    await expect(page.getByText(uniqueEmployee)).toHaveCount(0);
  } finally {
    releaseSwitch?.();
  }
  await expect(page.getByRole("heading", { name: "No employees in this category yet.", exact: true })).toHaveCount(2);
  await page.unroute("**/rest/v1/technical_employees*");
  await page.getByRole("combobox", { name: "Current project" }).first().selectOption(northProjectId);
  await expect(page.locator("tbody")).toContainText(uniqueEmployee);
  await page.reload();
  await expect(page.locator("tbody")).toContainText(uniqueEmployee);

  await page.goto("/data");
  await expect(page).toHaveURL(/\/data$/);
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export All Data" })).toHaveCount(0);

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
  const employee = await createConfirmedLocalUser(admin, {
    email: employeeEmail,
    password,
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
  expect((await ownerClient.from("project_memberships").insert({
    organization_id: organizationId!, project_id: northProjectId, profile_id: employeeId!, status: "active",
    tracking_view_metric_ids: ["labour", `custom:${waterMetricId}`], tracking_metric_ids: ["labour"],
  })).error).toBeNull();

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, employeeEmail, password, "/on-site");
  await page.goto("/employees");
  await expect(page.getByRole("heading", { name: "Tracking metric unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Add (non-)?technical employee$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit record" })).toHaveCount(0);
  await page.goto("/labour");
  await page.getByRole("button", { name: /^View labour/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit record" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Zone 1 labourers").fill("43");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("tbody")).toContainText("43");
  await page.goto(`/work-log?item=${waterMetricId}&period=All+time`);
  await expect(page.locator("tbody")).toContainText("225");
  await expect(page.getByRole("button", { name: "Add entry" })).toHaveCount(0);
  await page.goto("/issues");
  await expect(page.getByRole("heading", { name: "Tracking metric unavailable" })).toBeVisible();
  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, ownerEmail, password);
  await page.goto("/issues");
  await issueRow.getByRole("button", { name: /^View / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete record" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete record", exact: true }).click();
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
