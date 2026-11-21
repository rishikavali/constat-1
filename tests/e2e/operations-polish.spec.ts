import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("Site issues reports, filters, edits, and resolves without a photo field", async ({ page }) => {
  await page.goto("/issues");
  await expect(page.getByRole("heading", { name: "Site issues" })).toBeVisible();
  await expect(page.locator(".site-issues-table thead th")).toHaveText(["Sl. No.", "Date", "Issue", "Status"]);
  await expect(page.getByRole("tab", { name: /Open/ })).toContainText("1");
  await page.screenshot({ path: "/private/tmp/constat-site-issues-list.png", fullPage: true });
  await page.getByRole("tab", { name: /Open/ }).click();
  await expect(page.locator(".site-issues-table tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Report issue" }).first().click();
  const form = page.getByRole("dialog", { name: "Report issue" });
  await expect(form.getByLabel("Issue")).toBeVisible();
  await expect(form.getByLabel("Details")).toBeVisible();
  await expect(form.getByLabel(/Photo/)).toHaveCount(0);
  await page.screenshot({ path: "/private/tmp/constat-site-issues-form.png" });
  await form.getByLabel("Issue").fill("  Loose handrail  ");
  await form.getByRole("button", { name: "Report issue" }).click();
  await expect(page.locator(".site-issues-table tbody tr").filter({ hasText: "Loose handrail" })).toHaveCount(1);
  await page.reload();
  await page.getByRole("tab", { name: /Open/ }).click();
  const row = page.locator(".site-issues-table tbody tr").filter({ hasText: "Loose handrail" });
  await row.getByRole("button", { name: "View Loose handrail" }).click();
  const details = page.getByRole("dialog", { name: "Loose handrail" });
  await page.screenshot({ path: "/private/tmp/constat-site-issues-detail.png" });
  await details.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("dialog", { name: "Edit issue" }).getByLabel("Details").fill("East stairwell");
  await page.getByRole("dialog", { name: "Edit issue" }).getByRole("button", { name: "Save changes" }).click();
  await row.getByRole("button", { name: "View Loose handrail" }).click();
  await expect(page.getByRole("dialog", { name: "Loose handrail" })).toContainText("East stairwell");
  await page.getByRole("dialog", { name: "Loose handrail" }).getByRole("button", { name: "Mark resolved" }).click();
  await page.getByRole("dialog", { name: "Loose handrail" }).locator(".record-view-actions").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".site-issues-table tbody tr").filter({ hasText: "Loose handrail" })).toHaveCount(0);
  await page.getByRole("tab", { name: /Resolved/ }).click();
  await expect(page.locator(".site-issues-table tbody tr").filter({ hasText: "Loose handrail" })).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/private/tmp/constat-site-issues-mobile.png", fullPage: true });
  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "dark"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({ path: "/private/tmp/constat-site-issues-mobile-dark.png", fullPage: true });
});
