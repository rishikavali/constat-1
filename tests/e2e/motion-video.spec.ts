import { expect, test } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

test.use({ video: "on", viewport: { width: 1280, height: 720 }, colorScheme: "dark", reducedMotion: "no-preference" });

test("record actual local empty-state and utility motion", async ({ page }) => {
  const admin = demoAccounts.find((entry) => entry.role === "super_admin")!;
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const data = JSON.parse(localStorage.getItem(key) || "{}");
    data.diesel = [];
    data.attendance = [];
    data.labour = [];
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Daily activity" })).toBeVisible();
  await expect(page.locator(".dashboard-section-illustrated .empty-illustration")).toBeVisible();
  await page.waitForTimeout(650);

  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Dark" })).toBeVisible();
  await page.waitForTimeout(350);
  await page.getByRole("radio", { name: "Dark" }).click();
  await page.getByRole("button", { name: "Share feedback" }).click();
  await expect(page.getByRole("dialog", { name: "Share feedback" })).toBeVisible();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Help", exact: true }).click();
  await expect(page).toHaveURL(/\/help$/);
  await page.waitForTimeout(450);
});
