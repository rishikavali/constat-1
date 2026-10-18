import { expect, test, type Page } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

async function openDemo(page: Page) {
  const admin = demoAccounts.find((account) => account.role === "super_admin")!;
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
}

for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`dark lighting stays local on ${viewport.name} and Light remains unchanged`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openDemo(page);
    await page.getByRole("combobox", { name: "Date range" }).selectOption({ label: "7 days" });
    const metricTile = page.locator(".dashboard-stats .icon-tile").first();
    await expect(metricTile).toBeVisible();
    expect(await metricTile.evaluate((element) => getComputedStyle(element).boxShadow)).toContain("inset");
    expect(await page.locator(".dashboard-stats .stat").first().evaluate((element) => getComputedStyle(element).boxShadow)).toContain("inset");
    await page.screenshot({ path: testInfo.outputPath(`dark-populated-${viewport.name}.png`), animations: "disabled" });

    await page.getByRole("button", { name: "Share feedback" }).click();
    const dialog = page.getByRole("dialog", { name: "Share feedback" });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((element) => getComputedStyle(element).boxShadow)).toContain("inset");
    await page.screenshot({ path: testInfo.outputPath(`dark-dialog-${viewport.name}.png`), animations: "disabled" });
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await page.goto("/my-sites");
    const activeBadge = page.locator(".site-status-active, .badge-green").filter({ hasText: "Active" }).first();
    await expect(activeBadge).toBeVisible();
    expect(await activeBadge.evaluate((element) => getComputedStyle(element).boxShadow)).toContain("inset");
    await page.goto("/help");
    const helpTile = page.locator(".help-category .icon-tile").first();
    await expect(helpTile).toBeVisible();
    expect(await helpTile.evaluate((element) => getComputedStyle(element).boxShadow)).toContain("inset");
    await page.goto("/dashboard");

    await page.evaluate(() => {
      const key = "constat.database.v1";
      const data = JSON.parse(localStorage.getItem(key) || "{}");
      data.diesel = [];
      data.attendance = [];
      data.labour = [];
      localStorage.setItem(key, JSON.stringify(data));
    });
    await page.reload();
    const empty = page.locator(".dashboard-section-illustrated").first();
    await expect(empty.locator(".empty-illustration")).toBeVisible();
    expect(await empty.evaluate((element) => getComputedStyle(element).backgroundImage)).toContain("radial-gradient");
    await page.screenshot({ path: testInfo.outputPath(`dark-empty-${viewport.name}.png`), animations: "disabled" });

    await page.getByRole("button", { name: "Appearance", exact: true }).click();
    await page.getByRole("radio", { name: "Light" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await page.locator(".page-heading-main .icon-tile").first().evaluate((element) => getComputedStyle(element).display)).toBe("none");
    expect(await empty.evaluate((element) => getComputedStyle(element).backgroundImage)).toBe("none");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`light-regression-${viewport.name}.png`), animations: "disabled" });
  });
}
