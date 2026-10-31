import { expect, test } from "@playwright/test";

test("attendance starts with daily records and supports view, mark, edit and cancel", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/attendance");
  await expect(page.getByRole("button", { name: "Mark attendance" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark all present" })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Date range" }).selectOption("All time");
  const firstDay = page.locator(".attendance-days-table tbody tr").first();
  await expect(firstDay).toBeVisible();
  await firstDay.getByRole("button", { name: "View record" }).click();
  await expect(page.locator(".attendance-day-view")).toBeVisible();
  await expect(page.locator(".attendance-day-person").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark all present" })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to records" }).click();

  await page.getByRole("button", { name: "Mark attendance" }).click();
  await expect(page.getByRole("button", { name: "Mark all present" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Mark all present" })).toHaveCount(0);

  await page.getByRole("button", { name: "Mark attendance" }).click();
  await page.getByRole("button", { name: "Mark all present" }).click();
  await page.getByRole("button", { name: "Save attendance" }).click();
  await expect(page.getByRole("button", { name: "Mark attendance" })).toBeVisible();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const row = page.locator(".attendance-days-table tbody tr").filter({ hasText: new Date(`${today}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) });
  await expect(row).toHaveCount(1);
  const savedCount = await row.locator("td").nth(1).innerText();
  await row.getByRole("button", { name: "Edit record" }).click();
  await expect(page.getByRole("button", { name: "Mark all present" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(row.locator("td").nth(1)).toHaveText(savedCount);
  await row.getByRole("button", { name: "Edit record" }).click();
  await page.getByRole("group", { name: /Attendance for/ }).first().getByRole("button", { name: "Absent" }).click();
  await page.getByRole("button", { name: "Save attendance" }).click();
  await expect(row).toHaveCount(1);
  await expect(row.locator("td").nth(2)).toHaveText(/^[1-9]/);
});

test("employee without attendance access can view saved days but cannot mark or edit", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Employee" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/attendance");
  await expect(page.getByRole("button", { name: "Mark attendance" })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Date range" }).selectOption("All time");
  const firstDay = page.locator(".attendance-days-table tbody tr").first();
  await expect(firstDay).toBeVisible();
  await expect(firstDay.getByRole("button", { name: "Edit record" })).toHaveCount(0);
  await firstDay.getByRole("button", { name: "View record" }).click();
  await expect(page.locator(".attendance-day-view")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit record" })).toHaveCount(0);
});
