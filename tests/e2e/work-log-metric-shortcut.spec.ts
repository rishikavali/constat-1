import { expect, test } from "@playwright/test";

async function expandWorkLog(page: import("@playwright/test").Page) {
  const expand = page.locator("aside.sidebar").getByRole("button", { name: "Expand Work Log" });
  if (await expand.isVisible()) await expand.click();
}

test("Work Sheet opens Work Log metric management for add and reversible removal", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-log");

  await page.getByRole("button", { name: "Work Sheet actions" }).click();
  await page.getByRole("menuitem", { name: "Manage tracking metrics" }).click();
  await expect(page).toHaveURL(/\/custom-tracking\?group=Daily%20Work$/);
  const group = page.locator('[id="manage-group-Daily%20Work"]');
  await expect(group.getByRole("heading", { name: "Work Log" })).toBeVisible();

  await group.getByRole("button", { name: "Add tracker to Work Log" }).click();
  const form = page.getByRole("dialog", { name: "Add custom tracker" });
  await form.getByRole("textbox", { name: /Tracker name/ }).fill("BOQ shortcut test");
  await form.getByRole("button", { name: "Add tracker" }).click();
  await expect(form).toHaveCount(0);

  await page.goto("/work-activities");
  await page.reload();
  await expandWorkLog(page);
  await expect(page.locator("aside.sidebar").getByRole("link", { name: "BOQ shortcut test", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /BOQ shortcut test.*View records/ })).toBeVisible();

  await page.goto("/work-log");
  await page.getByRole("button", { name: "Work Sheet actions" }).click();
  await page.getByRole("menuitem", { name: "Manage tracking metrics" }).click();
  const item = group.locator("li").filter({ hasText: "BOQ shortcut test" });
  await item.getByRole("button", { name: "Actions for BOQ shortcut test" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Remove BOQ shortcut test?" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Remove metric" }).click();
  await expect(confirm).toHaveCount(0);
  await page.getByRole("button", { name: /Removed items/ }).click();
  await expect(page.getByRole("button", { name: "Restore BOQ shortcut test" })).toBeVisible();
  await page.goto("/work-activities");
  await expandWorkLog(page);
  await expect(page.locator("aside.sidebar").getByRole("link", { name: "BOQ shortcut test", exact: true })).toHaveCount(0);
});
