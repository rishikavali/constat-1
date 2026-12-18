import { expect, test } from "@playwright/test";
import { businessDay } from "../../src/lib/entry-edit-window";
import { shiftDay } from "../../src/lib/format";
import { setReportingPreset, reportingDateTrigger } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("Expenses use the shared period for totals without changing entry dates", async ({ page }) => {
  await page.goto("/accounts");
  const period = reportingDateTrigger(page);
  await setReportingPreset(page, "All time");
  await expect(page.locator(".daily-expenses-table tfoot")).toContainText("Total expenses");
  await expect(page.locator(".daily-expenses-table tfoot")).toContainText("₹12,430");
  await expect(page.locator(".daily-expenses-table")).not.toContainText("Invalid Date");
  await page.getByRole("button", { name: "Record expense", exact: true }).first().click();
  await expect(page.getByRole("dialog").locator('input[type="date"]')).toHaveValue(businessDay());
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "View expense SITE-0002" }).click();
  await expect(page.getByRole("dialog")).toContainText("Diesel purchase");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).first().click();
  await setReportingPreset(page, "Today");
  await expect(period).toHaveText("Today");
  await expect(page.locator("main")).not.toContainText("Invalid Date");
});

test("mobile Diesel register retains attachments, View, Edit and a readable period", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/diesel?period=All+time");
  await expect(page.getByRole("button", { name: /^Diesel Log date range: All time/ })).toBeVisible();
  const row = page.locator(".diesel-record-table tbody tr").filter({ hasText: "Excavator 01" }).first();
  await row.getByRole("button", { name: /View diesel entry/ }).click();
  const detail = page.getByRole("dialog", { name: /^Diesel entry/ });
  await expect(detail).toContainText("Total cost");
  await expect(detail.getByAltText("Saved meter photo")).toBeVisible();
  await expect(detail.getByAltText("Diesel bill")).toBeVisible();
  await detail.getByRole("button", { name: "Edit record" }).click();
  await expect(page.getByRole("dialog", { name: "Edit diesel" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("isolated Expense and Diesel forms validate, save and retain the shared period", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/accounts");
  await setReportingPreset(page, "All time");
  await page.getByRole("button", { name: "Record expense", exact: true }).first().click();
  let dialog = page.getByRole("dialog", { name: "Record expense" });
  await expect(dialog.getByRole("button", { name: "Save expense" })).toBeDisabled();
  await dialog.getByLabel("Description", { exact: false }).fill("Isolated expense fixture");
  await dialog.getByLabel("Amount", { exact: false }).fill("125");
  await expect(dialog.getByLabel("Amount (₹)").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).resolves.toBeGreaterThanOrEqual(16);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=", "base64");
  await dialog.getByLabel("Bill photo").setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: png });
  await dialog.getByRole("button", { name: "Save expense" }).click();
  await expect(dialog).toHaveCount(0);
  const expense = page.locator(".daily-expenses-table tbody tr").filter({ hasText: "Isolated expense fixture" });
  await expense.getByRole("button", { name: /View expense/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit record" }).click();
  dialog = page.getByRole("dialog", { name: "Edit expense" });
  await dialog.getByLabel("Amount", { exact: false }).fill("130");
  await dialog.getByRole("button", { name: "Save expense" }).click();
  await expect(expense).toContainText("₹130");
  await page.goto("/diesel");
  await expect(page.getByRole("button", { name: /^Diesel Log date range: All time/ })).toBeVisible();
  await page.getByRole("button", { name: "Record diesel", exact: true }).first().click();
  dialog = page.getByRole("dialog", { name: "Record diesel" });
  await expect(dialog.locator('input[type="date"]')).toHaveValue(businessDay());
  await dialog.getByLabel("Machine", { exact: false }).selectOption({ index: 1 });
  await dialog.getByLabel("Quantity (L)").fill("2");
  await dialog.getByLabel("Rate (₹/L)").fill("95");
  await dialog.getByLabel("Meter reading").fill("1500");
  await expect(dialog.locator(".machinery-form-result output")).toHaveText("₹190");
  await dialog.getByRole("button", { name: "Save diesel" }).click();
  await expect(dialog).toHaveCount(0);
  const diesel = page.locator(".diesel-record-table tbody tr").filter({ hasText: "₹190" });
  await expect(diesel).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Diesel Log date range: All time/ })).toBeVisible();
  await expect(diesel).toHaveCount(1);
  await diesel.getByRole("button", { name: /View diesel entry/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete record" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("mobile long names, legacy missing bill and empty custom periods stay usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/diesel?period=All+time");
  // This browser context is the disposable demo. The fixture never touches cloud rows.
  await page.evaluate((date) => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const first = db.diesel[0];
    first.date = date;
    first.billPhoto = "";
    first.legacyMissingBill = true;
    db.diesel = [first];
    db.machines.find((machine: { id: string }) => machine.id === first.machineId).name =
      "Excavator with a deliberately long name for a narrow site record card";
    localStorage.setItem(key, JSON.stringify(db));
  }, businessDay());
  await page.reload();
  const row = page.locator(".diesel-record-table tbody tr").filter({ hasText: "deliberately long name" }).first();
  await row.getByRole("button", { name: /View diesel entry/ }).click();
  const detail = page.getByRole("dialog", { name: /^Diesel entry/ });
  await expect(detail).toContainText("Excavator with a deliberately long name");
  await expect(detail).toContainText("Total cost");
  await expect(detail.getByRole("button", { name: "Open diesel bill" })).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).first().click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const emptyDay = shiftDay(businessDay(), -1);
  await page.getByRole("button", { name: /^Diesel Log date range:/ }).click();
  await page.getByRole("menuitem", { name: "Custom" }).click();
  const sheet = page.getByRole("dialog", { name: "Custom date range" });
  await sheet.getByLabel("From", { exact: true }).fill(emptyDay);
  await sheet.getByLabel("To", { exact: true }).fill(emptyDay);
  await sheet.getByRole("button", { name: "Apply" }).click();
  await expect(page.locator(".diesel-record-table .empty")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
