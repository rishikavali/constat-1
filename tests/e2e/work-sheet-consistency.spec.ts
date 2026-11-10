import { expect, test } from "@playwright/test";

test("Work Log count, Work Sheet rows and sidebar share active work items", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: "Work Log", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Work Log" })).toBeVisible();
  const sheetCard = page.locator(".group-stat-card").filter({ has: page.getByRole("heading", { name: "Work Sheet" }) });
  await expect(sheetCard).toContainText("Active work items");
  await expect(sheetCard).toContainText("0");
  await expect(sheetCard).toContainText("Open Work Sheet");

  await page.getByRole("button", { name: "Actions for Work Log group" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Add work item", "Add custom metric", "Manage group"]);
  await page.getByRole("menuitem", { name: "Add work item" }).click();
  const form = page.getByRole("dialog", { name: "Add work item" });
  await form.getByRole("textbox", { name: "Description of work *" }).fill("Earth Work");
  await form.getByRole("combobox", { name: "Unit *" }).fill("m³");
  await form.getByRole("button", { name: "Save work item" }).click();

  await expect(sheetCard).toContainText("1");
  await page.goto("/work-log");
  const rowLink = page.locator(".work-sheet-table").getByRole("link", { name: "Earth Work" });
  await expect(rowLink).toHaveCount(1);
  const href = await rowLink.getAttribute("href");
  await expect(page.locator("#workspace-sidebar").getByRole("link", { name: "Earth Work" })).toHaveAttribute("href", href!);
  await rowLink.click();
  await expect(page).toHaveURL(new RegExp(`${href!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(page.getByRole("heading", { name: "Earth Work" })).toBeVisible();

  await page.goto("/work-activities");
  await expect(sheetCard).toContainText("1");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("Today");
  await expect(sheetCard).toContainText("1");
  await page.reload();
  await expect(sheetCard).toContainText("1");
  await page.goto("/work-log");
  await expect(page.locator(".work-sheet-table").getByRole("link", { name: "Earth Work" })).toHaveCount(1);
});
