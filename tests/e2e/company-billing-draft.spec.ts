import { expect, test } from "@playwright/test";

const localSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

test("a company Admin can plan sites without payment or activation", async ({ page }) => {
  const api = new URL(localSupabaseUrl);
  if (api.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(api.hostname)) {
    throw new Error("Billing draft browser tests require disposable local Supabase.");
  }
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const projectName = `Billing draft site ${suffix}`;
  const secondProjectName = `Billing draft second site ${suffix}`;

  await page.route(/\/(auth|rest)\/v1\//, async (route) => {
    const host = new URL(route.request().url()).hostname;
    if (!["localhost", "127.0.0.1"].includes(host)) {
      await route.abort();
      throw new Error("The application attempted to access nonlocal Supabase.");
    }
    await route.continue();
  });

  await page.goto("/pricing");
  await expect(page.getByText("₹2,999", { exact: true })).toBeVisible();
  await expect(page.getByText("Every active site is ₹2,999 per month", { exact: false })).toBeVisible();
  await expect(page.getByText("A site added mid-cycle costs ₹2,999 immediately", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Yearly" })).toHaveCount(0);
  await expect(page.getByText("Billing checkout is not yet available", { exact: false })).toBeVisible();

  await page.goto("/signup");
  await page.getByLabel("Full Name").fill("Local Billing Test");
  await page.getByLabel("Email Address").fill(`billing-${suffix}@example.test`);
  await page.getByLabel("Username").fill(`billing_${suffix}`);
  await page.getByLabel("Password", { exact: false }).first().fill("LocalTest@1234");
  await page.getByLabel("Confirm Password").fill("LocalTest@1234");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page).toHaveURL(/\/onboarding\/company$/);
  await page.getByLabel("Company name").fill(`Local Billing ${suffix}`);
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page).toHaveURL(/\/projects$/);

  await page.getByRole("button", { name: "Add project" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name").fill(projectName);
  await dialog.getByLabel("Site name").fill(projectName);
  await dialog.getByLabel("Location").fill("Local test site");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog).toHaveCount(0);

  const draft = page.getByRole("region", { name: "Company billing draft" });
  await expect(draft.getByText("no payment is taken", { exact: false })).toBeVisible();
  const site = draft.getByRole("checkbox", { name: projectName });
  await site.click();
  await expect(site).toBeChecked();
  await expect(draft).toContainText("₹2,999");
  await page.getByRole("button", { name: "Add project" }).first().click();
  await dialog.getByLabel("Project name").fill(secondProjectName);
  await dialog.getByLabel("Site name").fill(secondProjectName);
  await dialog.getByLabel("Location").fill("Second local test site");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog).toHaveCount(0);
  const secondSite = draft.getByRole("checkbox", { name: secondProjectName });
  await secondSite.click();
  await expect(draft).toContainText("₹5,998");
  await page.reload();
  await expect(draft.getByRole("checkbox", { name: projectName })).toBeChecked();
  await expect(draft.getByRole("checkbox", { name: secondProjectName })).toBeChecked();
  await expect(draft).toContainText("no site is activated or deactivated");
  await draft.getByRole("checkbox", { name: projectName }).click();
  await expect(draft.getByRole("checkbox", { name: projectName })).not.toBeChecked();

  let injected = false;
  await page.route("**/rest/v1/rpc/project_billing_access_status", async (route) => {
    const host = new URL(route.request().url()).hostname;
    if (!["localhost", "127.0.0.1"].includes(host)) {
      await route.abort();
      throw new Error("A billing check attempted to access nonlocal Supabase.");
    }
    if (!injected) {
      injected = true;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ message: "Injected local billing read failure" }),
      });
      return;
    }
    await route.continue();
  });
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Site access could not be checked" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Site overview" })).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Site overview" })).toBeVisible();
  expect(injected).toBe(true);
});
