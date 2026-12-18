import { expect, test } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

test("demo role cards sign in both roles without exposing credentials on normal login", async ({ page }) => {

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Copy / })).toHaveCount(0);

  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Public navigation" }).getByRole("link", { name: "Login", exact: true })).toHaveAttribute("href", "/login");
  await page.getByRole("link", { name: "Explore demo" }).click();
  await expect(page).toHaveURL(/\/demo-login$/);
  await expect(page.getByRole("heading", { level: 1, name: "See how your site works." })).toBeVisible();

  const demoText = await page.locator("body").innerText();
  for (const account of demoAccounts) {
    expect(demoText).not.toContain(account.email);
    expect(demoText).not.toContain(account.password);
  }

  for (const account of demoAccounts) {
    await page.getByRole("button", { name: `Explore as ${account.role === "super_admin" ? "Super Admin" : "Employee"}` }).click();
    const admin = account.role === "super_admin";
    await expect(page).toHaveURL(admin ? /\/dashboard$/ : /\/on-site$/);
    await expect(page.getByRole("heading", { name: admin ? "Site standing" : "On site", exact: true })).toBeVisible();
    // Use the same browser cookie path as the workspace navigation on HTTP loopback.
    const billingResponse = await page.evaluate(async () => {
      const response = await fetch("/api/razorpay/live-subscription", { method: "POST", redirect: "manual" });
      return { status: response.status, body: await response.json() };
    });
    expect(billingResponse).toEqual({ status: 403, body: { error: "Billing is unavailable in the demo." } });
    await page.getByRole("button", { name: "Open account menu" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Logout", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/demo-login");
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "See how your site works." })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
