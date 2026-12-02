import { expect, test } from "@playwright/test";

test("an Earlier Daily Work bookmark opens the current Work Sheet for a Super Admin", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/work?record=obsolete");
  await expect(page).toHaveURL(/\/work-log$/);
  await expect(page.getByRole("heading", { name: "Work Sheet", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Earlier Daily Work records" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add Work Entry", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add entry", exact: true })).toBeVisible();

  await page.goto("/data");
  const reports = page.getByRole("combobox", { name: "Report", exact: true });
  await expect(reports.locator('option[value="work-log"]')).toHaveCount(1);
  await expect(reports.locator('option[value="work"], option[value="work-activity-types"]')).toHaveCount(0);
});

test("an older Daily Work grant alone cannot open Work Sheet from a bookmark", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Employee" }).click();
  await expect(page).toHaveURL(/\/on-site$/);
  await page.evaluate(() => {
    const key = "constat.accounts.v1";
    const accounts = JSON.parse(localStorage.getItem(key)!);
    const assignment = accounts.memberships.find((row: { userId: string }) => row.userId === "user-demo-employee");
    if (!assignment) throw new Error("Missing demo Employee assignment.");
    assignment.trackingViewMetricIds = ["work"];
    assignment.trackingMetricIds = ["work"];
    localStorage.setItem(key, JSON.stringify(accounts));
  });

  await page.goto("/work");
  await expect(page).toHaveURL(/\/work-log$/);
  await expect(page.getByRole("heading", { name: "Tracking metric unavailable", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Add entry|Add Work Entry/ })).toHaveCount(0);
});
