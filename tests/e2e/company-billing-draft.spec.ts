import { expect, test } from "@playwright/test";

const localSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

test("a company Admin can save independent pending sites without payment or activation", async ({ page }) => {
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
  await expect(page.getByText("A new site starts its own ₹2,999 monthly subscription", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Yearly" })).toHaveCount(0);
  await expect(page.getByText("Live billing is not enabled", { exact: false })).toBeVisible();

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
  await expect(page).toHaveURL(/\/my-sites$/);

  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name").fill(projectName);
  await dialog.getByLabel("Site name").fill(projectName);
  await dialog.getByLabel("Location").fill("Local test site");
  await dialog.getByRole("button", { name: "Save site and continue" }).click();
  await expect(dialog.getByRole("heading", { name: `Continue checkout for ${projectName}` })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const subscriptions = page.getByRole("region", { name: "Site subscriptions", exact: true });
  const site = page.getByRole("region", { name: `Subscription for ${projectName}`, exact: true });
  await expect(site).toContainText("Pending payment — site locked");
  await expect(subscriptions).toContainText("₹2,999/month");
  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  await dialog.getByLabel("Project name").fill(secondProjectName);
  await dialog.getByLabel("Site name").fill(secondProjectName);
  await dialog.getByLabel("Location").fill("Second local test site");
  await dialog.getByRole("button", { name: "Save site and continue" }).click();
  await expect(dialog.getByRole("heading", { name: `Continue checkout for ${secondProjectName}` })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const secondSite = page.getByRole("region", { name: `Subscription for ${secondProjectName}`, exact: true });
  await expect(secondSite).toContainText("Pending payment — site locked");
  await page.reload();
  await expect(site).toContainText("Pending payment — site locked");
  await expect(secondSite).toContainText("Pending payment — site locked");
  await expect(subscriptions).toContainText("own renewal date");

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
  await expect(page.getByRole("heading", { name: "This site is pending payment" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Site overview" })).toHaveCount(0);
  expect(injected).toBe(true);
});
