import { expect, test } from "@playwright/test";

test("Work Log keeps two destinations while Work Sheet retains pricing and item editing", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-activities");
  await expect(page.getByRole("link", { name: /Open Work Sheet/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Open Work Diary/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add work item" })).toHaveCount(0);
  await page.screenshot({ path: "/private/tmp/constat-work-log-overview.png", fullPage: true });

  await page.goto("/work-log");
  await expect(page.getByRole("button", { name: "Manage tracking metrics" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add work item" }).first().click();
  const add = page.getByRole("dialog", { name: "Add work item" });
  await add.getByRole("textbox", { name: /Description of work/ }).fill("QA priced piling");
  await add.getByRole("combobox", { name: /Unit/ }).click();
  await add.getByRole("listbox", { name: /Unit/ }).getByRole("option", { name: "m³" }).click();
  await add.getByRole("spinbutton", { name: /Rate per m³/ }).fill("100");
  await add.getByRole("button", { name: "Save work item" }).click();
  await page.getByRole("button", { name: "QA priced piling" }).click();
  const entries = page.getByRole("dialog", { name: "QA priced piling" });
  await entries.getByRole("button", { name: "Add entry" }).first().click();
  const form = page.getByRole("dialog", { name: "Add QA priced piling entry" });
  await form.getByRole("spinbutton", { name: /Quantity executed/ }).fill("2");
  await form.getByRole("button", { name: "Save entry" }).click();
  await entries.getByRole("button", { name: "Close" }).first().click();
  await expect(entries).toHaveCount(0);
  await expect(page.locator(".work-value-table thead th")).toHaveText([
    "Sl. No.", "Work item", "Quantity executed", "Unit", "Rate (₹/unit)", "Value (₹)",
  ]);
  const priced = page.locator(".work-value-table tbody tr").filter({ hasText: "QA priced piling" });
  await expect(priced).toContainText("₹100");
  await expect(priced).toContainText("₹200");
  await expect(page.getByText("Total value of work recorded")).toBeVisible();
  await page.screenshot({ path: "/private/tmp/constat-work-sheet-pricing.png", fullPage: true });
  await page.reload();
  await expect(priced).toContainText("₹200");
  if (!await page.getByRole("dialog", { name: "QA priced piling" }).isVisible())
    await page.getByRole("button", { name: "QA priced piling", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "QA priced piling" }).getByRole("button", { name: "Edit rate" })).toBeVisible();
  await page.getByRole("dialog", { name: "QA priced piling" }).getByRole("button", { name: "Close" }).first().click();

  await page.getByRole("button", { name: "Expand Work Log" }).click();
  await page.goto("/custom-tracking");
  await expect(page.getByRole("link", { name: "Work Sheet" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Work Diary" }).first()).toBeVisible();
  await page.screenshot({ path: "/private/tmp/constat-tracking-setup-work-log.png", fullPage: true });
});
