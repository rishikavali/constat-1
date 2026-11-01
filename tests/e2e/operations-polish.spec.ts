import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

for (const { path, filterLabels, detail } of [
  { path: "/stores", filterLabels: ["All store items", "All usage statuses"], detail: "2 Nos" },
  { path: "/issues", filterLabels: ["All issue types", "All severities", "All statuses"], detail: "Hydraulic pressure dropped" },
]) {
  test(`${path} keeps the shared period and opens compact record actions`, async ({ page }) => {
    await page.goto(path);
    const period = page.getByRole("combobox", { name: "Date range" });
    for (const preset of ["Today", "7 days", "30 days", "All time"]) {
      await period.selectOption(preset);
      await expect(page.locator(".polished-operation-filters .date-period-summary")).not.toBeEmpty();
    }
    for (const label of filterLabels)
      await expect(page.locator(".polished-operation-filters option", { hasText: label })).toHaveCount(1);
    await period.selectOption("Custom");
    await expect(page.getByRole("textbox", { name: "From date" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "To date" })).toBeVisible();
    await period.selectOption("All time");
    await expect(page.getByRole("textbox", { name: "From date" })).not.toBeVisible();
    const row = page.locator("tbody tr").filter({ hasText: detail }).first();
    await row.getByRole("button", { name: /^View / }).click();
    await expect(page.getByRole("dialog")).toContainText(detail);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await row.getByRole("button", { name: /^Actions for / }).click();
    await expect(page.getByRole("menuitem", { name: "Edit" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Delete" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await expect(page.getByRole("dialog", { name: /^Edit / })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await row.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("tbody tr").filter({ hasText: detail }).first()).toBeVisible();
  });
}
