import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";
import { createLegacyLocalProject } from "./legacy-project-fixture";
import { createLocalOwnerFixture } from "./local-owner-fixture";

const localSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

function assertDisposableLocalEnvironment() {
  const url = new URL(localSupabaseUrl);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(url.hostname)
  ) {
    throw new Error(
      "Employee onboarding browser tests require disposable local Supabase.",
    );
  }
}

async function register(
  page: Page,
  email: string,
  username: string,
  password: string,
) {
  await page.goto("/signup/employee");
  await page.getByLabel("Full Name").fill("Local Onboarding Test");
  await page.getByLabel("Email Address").fill(email);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: false }).first().fill(password);
  await page.getByLabel("Confirm Password").fill(password);
  await page.getByRole("button", { name: "Create Employee account" }).click();
  await expect(page).toHaveURL(/\/onboarding\/company$/);
}

async function createProject(page: Page, name: string) {
  await createLegacyLocalProject(page, name);
}

test("verified Employee invitation, approval and first sign-in stay within one project", async ({
  page,
  browser,
}) => {
  test.setTimeout(120000);
  assertDisposableLocalEnvironment();
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const ownerEmail = `owner-${suffix}@example.test`;
  const employeeEmail = `employee-${suffix}@example.test`;
  const password = "LocalTest@1234";
  const companyName = `Onboarding ${suffix}`;
  const northName = `North ${suffix}`;
  const southName = `South ${suffix}`;

  const applicationSupabaseHosts = new Set<string>();
  await page.route(/\/(auth|rest)\/v1\//, async (route) => {
    const host = new URL(route.request().url()).hostname;
    applicationSupabaseHosts.add(host);
    if (!["127.0.0.1", "localhost"].includes(host)) {
      await route.abort();
      throw new Error("The application attempted to access nonlocal Supabase.");
    }
    await route.continue();
  });

  await createLocalOwnerFixture(page, companyName, { email: ownerEmail, password });
  expect([...applicationSupabaseHosts]).toEqual([new URL(localSupabaseUrl).hostname]);
  await page.goto("/my-sites");
  await createProject(page, northName);
  await createProject(page, southName);

  await page.goto("/users");
  await page.getByRole("button", { name: "Invite employee" }).click();
  await page.getByLabel("Employee email").fill(employeeEmail);
  await page.getByRole("button", { name: "Create invitation" }).click();
  const code = await page.getByLabel("Invitation code").inputValue();
  expect(code).toMatch(/^[0-9a-f-]{36}$/);
  await page.getByRole("dialog", { name: "Invite employee" }).getByRole("button", { name: "Close" }).last().click();

  const employeeContext = await browser.newContext();
  const employeePage = await employeeContext.newPage();
  try {
    await register(employeePage, employeeEmail, `employee_${suffix}`, password);
    await employeePage.getByLabel("Invitation code").fill(code);
    await employeePage
      .getByRole("button", { name: "Request Employee access" })
      .click();
    await expect(
      employeePage.getByRole("heading", { name: "Waiting for approval." }),
    ).toBeVisible();
    await employeePage.goto("/dashboard");
    await expect(employeePage).toHaveURL(/\/onboarding\/company$/);

    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Choose projects" }),
    ).toHaveCount(1);
    await page.getByRole("button", { name: "Choose projects" }).click();
    await page.getByRole("checkbox", { name: northName }).check();
    await expect(page.getByRole("checkbox", { name: southName })).not.toBeChecked();
    await page.getByRole("button", { name: "Approve and assign" }).click();
    await expect(
      page.getByRole("button", { name: "Choose projects" }),
    ).toHaveCount(0);

    await employeePage
      .getByRole("button", { name: "Check access again" })
      .click();
    await expect(employeePage).toHaveURL(/\/on-site$/);
    await expect(employeePage.getByRole("banner")).toContainText(companyName);
    await expect(employeePage.getByRole("banner").getByRole("combobox", { name: "Current project" })).toContainText(
      northName,
    );
    await expect(employeePage.getByRole("banner").getByRole("combobox", { name: "Current project" })).not.toContainText(
      southName,
    );
    await employeePage
      .getByRole("button", { name: "Open account menu" })
      .click();
    await employeePage
      .getByRole("button", { name: "Logout", exact: true })
      .click();
    await expect(employeePage).toHaveURL(/\/login$/);
    await login(employeePage, employeeEmail, password, "/on-site");
    await expect(employeePage.getByRole("banner").getByRole("combobox", { name: "Current project" })).toContainText(
      northName,
    );
    await expect(employeePage.getByRole("banner").getByRole("combobox", { name: "Current project" })).not.toContainText(
      southName,
    );
    await page.getByRole("button", { name: "Actions for Local Onboarding Test" }).click();
    await page.getByRole("menuitem", { name: "Deactivate employee" }).click();
    const confirmation = page.getByRole("dialog", {
      name: "Deactivate Employee?",
    });
    await confirmation.getByRole("button", { name: "Deactivate Employee" }).click();
    await expect(confirmation).toHaveCount(0);
    await employeePage.reload();
    await expect(employeePage).toHaveURL(/\/onboarding\/company$/);
    await expect(employeePage.getByRole("heading", {
      name: "Employee access deactivated.",
    })).toBeVisible();
    await expect(employeePage.getByLabel("Current project")).toHaveCount(0);
  } finally {
    await employeeContext.close();
  }
});
