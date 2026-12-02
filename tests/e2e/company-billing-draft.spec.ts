import { expect, test } from "@playwright/test";
import { createLocalOwnerFixture } from "./local-owner-fixture";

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

  await createLocalOwnerFixture(page, "Local Billing Test");
  await page.goto("/my-sites");

  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name").fill(projectName);
  await dialog.getByLabel("Site location").fill("Local test site");
  await dialog.getByRole("button", { name: "Save site and continue" }).click();
  await expect(dialog.getByRole("heading", { name: `Continue checkout for ${projectName}` })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const site = page.getByRole("row").filter({ hasText: projectName });
  await expect(site).toContainText("Awaiting first payment");
  await expect(site).toContainText("Payment pending — read-only");
  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  await dialog.getByLabel("Project name").fill(secondProjectName);
  await dialog.getByLabel("Site location").fill("Second local test site");
  await dialog.getByRole("button", { name: "Save site and continue" }).click();
  await expect(dialog.getByRole("heading", { name: `Continue checkout for ${secondProjectName}` })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const secondSite = page.getByRole("row").filter({ hasText: secondProjectName });
  await expect(secondSite).toContainText("Awaiting first payment");
  await page.reload();
  await expect(site).toContainText("Payment pending — read-only");
  await expect(secondSite).toContainText("Payment pending — read-only");

  let injected = false;
  await page.route("**/rest/v1/rpc/project_renewal_status", async (route) => {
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
  await expect(page.getByRole("heading", { name: "Site standing" })).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "This site is pending payment" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Site standing" })).toHaveCount(0);
  expect(injected).toBe(true);
});
