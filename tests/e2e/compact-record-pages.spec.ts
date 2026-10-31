import { expect, test } from "@playwright/test";
import { businessDay } from "../../src/lib/entry-edit-window";
import { displayDate, shiftDay } from "../../src/lib/format";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("Expenses use the shared period for totals without changing entry dates", async ({ page }) => {
  await page.goto("/accounts");
  const period = page.getByRole("combobox", { name: "Date range" });
  await period.selectOption("All time");
  await expect(page.locator(".compact-record-stats")).toContainText("Total expenses · All time");
  await expect(page.locator(".compact-record-stats")).toContainText("₹7,600");
  await expect(page.locator(".compact-record-period")).toContainText("All recorded dates");
  await expect(page.locator(".expenses-record-table")).toContainText("SITE-0002");
  await expect(page.locator(".expenses-record-table")).toContainText("Expense");
  await expect(page.locator(".expenses-record-table")).not.toContainText("Invalid Date");
  await page.getByRole("button", { name: "Add Expense", exact: true }).first().click();
  await expect(page.getByRole("dialog").getByLabel("Date", { exact: false })).toHaveValue(businessDay());
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "View expense SITE-0002" }).click();
  await expect(page.getByRole("dialog")).toContainText("Diesel purchase");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await period.selectOption("Today");
  await expect(page.locator(".compact-record-stats")).toContainText("Total expenses · Today");
  await expect(page.locator(".compact-record-stats")).not.toContainText("Invalid Date");
});

test("mobile Diesel cards retain attachments, View, Edit and a readable period", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/diesel");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("All time");
  await expect(page.locator(".compact-record-stats")).toContainText("616 L");
  await expect(page.locator(".compact-record-stats")).toContainText("₹58,520");
  await expect(page.locator(".compact-record-stats")).toContainText("₹95");
  const card = page.locator(".compact-record-card").first();
  await expect(card).toContainText("Excavator 01");
  await expect(card.getByRole("button", { name: /Preview meter photo/ })).toBeVisible();
  await expect(card.getByRole("button", { name: /Preview diesel bill/ })).toBeVisible();
  await card.getByRole("button", { name: /View diesel entry/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Total cost");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await card.getByRole("button", { name: /Actions for diesel entry/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(page.getByRole("dialog", { name: "Edit Diesel Entry" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("isolated Expense and Diesel forms validate, save and retain the shared period", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/accounts");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("All time");
  await page.getByRole("button", { name: "Add Expense", exact: true }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add Expense" });
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog.getByRole("alert").first()).toBeVisible();
  await dialog.getByLabel("Category", { exact: false }).selectOption({ label: "Diesel" });
  await dialog.getByLabel("Description", { exact: false }).fill("Isolated expense fixture");
  await dialog.getByLabel("Amount", { exact: false }).fill("125");
  await dialog.getByLabel("Paid to / received from", { exact: false }).fill("Test vendor");
  await expect(dialog.locator("input[name='amount']").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).resolves.toBeGreaterThanOrEqual(16);
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".compact-record-card").first()).toContainText("Isolated expense fixture");
  await page.locator(".compact-record-card").first().getByRole("button", { name: /Actions for expense/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  dialog = page.getByRole("dialog", { name: "Edit Expense" });
  await dialog.getByLabel("Amount", { exact: false }).fill("130");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".compact-record-card").first()).toContainText("₹130");
  await page.goto("/diesel");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("All time");
  await page.getByRole("button", { name: "Add Diesel Entry", exact: true }).first().click();
  dialog = page.getByRole("dialog", { name: "Add Diesel Entry" });
  await expect(dialog.getByLabel("Date", { exact: false })).toHaveValue(businessDay());
  await dialog.getByLabel("Machine", { exact: false }).selectOption({ index: 1 });
  await dialog.getByLabel("Diesel filled (L)").fill("2");
  await dialog.getByLabel("Cost per litre (₹)").fill("95");
  await dialog.getByLabel("Meter reading").fill("1500");
  await expect(dialog.locator(".calculation strong")).toHaveText("₹190");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=", "base64");
  await dialog.getByLabel("Meter photo", { exact: true }).setInputFiles({ name: "meter.png", mimeType: "image/png", buffer: png });
  await dialog.getByLabel("Diesel bill photo", { exact: true }).setInputFiles({ name: "bill.png", mimeType: "image/png", buffer: png });
  await expect(dialog.getByText("Processing photo…")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".compact-record-card").filter({ hasText: "₹190" })).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("All time");
  await expect(page.locator(".compact-record-card").filter({ hasText: "₹190" })).toHaveCount(1);
  await page.locator(".compact-record-card").filter({ hasText: "₹190" }).getByRole("button", { name: /Actions for diesel entry/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("mobile long names, legacy missing bill and empty custom periods stay usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/diesel");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("All time");
  // This browser context is the disposable demo. The fixture never touches cloud rows.
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const first = db.diesel[0];
    first.billPhoto = "";
    first.legacyMissingBill = true;
    db.machines.find((machine: { id: string }) => machine.id === first.machineId).name =
      "Excavator with a deliberately long name for a narrow site record card";
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.reload();
  await expect(page.locator(".compact-record-card").first()).toContainText("deliberately long name");
  await expect(page.locator(".compact-record-card").filter({ hasText: "Missing (legacy)" })).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const emptyDay = shiftDay(businessDay(), -20);
  await page.getByRole("combobox", { name: "Date range" }).selectOption("Custom");
  await page.getByRole("textbox", { name: "From date" }).fill(displayDate(emptyDay));
  await page.getByRole("textbox", { name: "From date" }).press("Tab");
  await page.getByRole("textbox", { name: "To date" }).fill(displayDate(emptyDay));
  await page.getByRole("textbox", { name: "To date" }).press("Tab");
  await expect(page.locator(".compact-record-stats")).toContainText("0 L");
  await expect(page.locator(".diesel-record-table .empty")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
