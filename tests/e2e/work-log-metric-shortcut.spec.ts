import { expect, test } from "@playwright/test";

test("Work Sheet opens Work Log metric management for add and reversible removal", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-log");

  await page.getByRole("button", { name: "Work Sheet actions" }).click();
  await page.getByRole("menuitem", { name: "Manage tracking metrics" }).click();
  await expect(page).toHaveURL(/\/custom-tracking\?group=Daily%20Work$/);
  const group = page.locator('[id="manage-group-Daily%20Work"]');
  await expect(group.getByRole("button", { name: /Work Log .* metrics/ })).toHaveAttribute("aria-expanded", "true");

  await group.getByRole("button", { name: "Add tracking metric" }).click();
  const form = page.getByRole("dialog", { name: "Add tracking metric" });
  await form.getByRole("textbox", { name: /Metric name/ }).fill("BOQ shortcut test");
  await form.getByRole("textbox", { name: /Field name/ }).fill("Quantity");
  await form.getByRole("textbox", { name: "Unit" }).fill("m³");
  await form.getByRole("button", { name: "Save metric" }).click();
  await expect(form).toHaveCount(0);

  await page.goto("/work-activities");
  await page.reload();
  await expect(page.getByRole("link", { name: "BOQ shortcut test", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /BOQ shortcut test.*View records/ })).toBeVisible();

  await page.goto("/work-log");
  await page.getByRole("button", { name: "Work Sheet actions" }).click();
  await page.getByRole("menuitem", { name: "Manage tracking metrics" }).click();
  const item = group.locator("li").filter({ has: page.getByRole("link", { name: "BOQ shortcut test" }) });
  await item.getByRole("button", { name: "Actions for BOQ shortcut test" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Remove BOQ shortcut test?" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Remove metric" }).click();
  await expect(confirm).toHaveCount(0);
  await page.getByRole("button", { name: /Removed items/ }).click();
  await expect(page.getByRole("button", { name: "Restore BOQ shortcut test" })).toBeVisible();
  await page.goto("/work-activities");
  await expect(page.getByRole("link", { name: "BOQ shortcut test", exact: true })).toHaveCount(0);
});
