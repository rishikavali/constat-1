import { expect, test } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

test("demo login copies each value, signs in both roles, and leaves normal login separate", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Copy / })).toHaveCount(0);

  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Public navigation" }).getByRole("link", { name: "Login", exact: true })).toHaveAttribute("href", "/login");
  await page.getByRole("button", { name: "Try ConStat" }).click();
  await page.getByRole("link", { name: "Go to login" }).click();
  await expect(page).toHaveURL(/\/demo-login$/);
  await expect(page.getByRole("heading", { level: 1, name: "Demo login" })).toBeVisible();

  for (const account of demoAccounts) {
    const role = account.role === "super_admin" ? "Super Admin" : "Employee";
    for (const field of ["email", "password"] as const) {
      const button = page.getByRole("button", { name: `Copy ${role} ${field}` });
      if (account.role === "super_admin" && field === "email") {
        await button.focus();
        await page.keyboard.press("Enter");
      } else {
        await button.click();
      }
      await expect(button.locator("../..").getByRole("status")).toHaveText("Copied");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(account[field]);
    }
  }

  for (const account of demoAccounts) {
    await page.getByLabel("Email Address").fill(account.email);
    await page.locator('input[name="password"]').fill(account.password);
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Site overview" })).toBeVisible();
    const billingResponse = await page.request.post("/api/razorpay/live-subscription", { data: {} });
    expect(billingResponse.status()).toBe(403);
    await page.getByRole("button", { name: "Open account menu" }).click();
    await page.getByRole("button", { name: "Logout", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/demo-login");
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Demo login" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
