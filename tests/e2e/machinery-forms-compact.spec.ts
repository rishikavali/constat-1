import { expect, test } from "@playwright/test";

test("machine and diesel compact forms save without photos and persist calculated cost", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/machinery");
  await page.getByRole("button", { name: "Add machine" }).click();
  const machine = page.getByRole("dialog", { name: "Add machine" });
  await expect(machine.getByText("* Required")).toBeVisible();
  await machine.getByRole("textbox", { name: /Machine name/ }).fill("QA compact pump");
  await machine.getByRole("textbox", { name: /Machine type/ }).fill("Pump");
  await machine.getByRole("combobox", { name: /Meter unit/ }).selectOption("Hours");
  await machine.getByRole("button", { name: "Save machine" }).click();
  await expect(machine).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".machinery-records-table")).toContainText("QA compact pump");
  await page.locator(".machinery-records-table tbody tr").filter({ hasText: "QA compact pump" })
    .getByRole("button", { name: /View/ }).click();
  await page.getByRole("dialog", { name: "Record details" }).getByRole("button", { name: "Edit machine" }).click();
  const machineEdit = page.getByRole("dialog", { name: "Edit machine" });
  await machineEdit.getByRole("textbox", { name: /Registration \/ identification/ }).fill("QA-01");
  await machineEdit.getByRole("button", { name: "Save changes" }).click();
  await expect(machineEdit).toHaveCount(0);

  await page.goto("/diesel");
  await page.getByRole("button", { name: /Record diesel/ }).click();
  const diesel = page.getByRole("dialog", { name: "Record diesel" });
  await diesel.getByRole("combobox", { name: /Machine/ }).selectOption({ label: "QA compact pump" });
  await diesel.getByRole("spinbutton", { name: /Quantity/ }).fill("45");
  await diesel.getByRole("spinbutton", { name: /Rate/ }).fill("95");
  await diesel.getByRole("spinbutton", { name: /Meter reading/ }).fill("1248");
  await expect(diesel.locator(".machinery-form-result output")).toHaveText("₹4,275");
  await expect(diesel.getByText(/Meter photo|Diesel bill photo/)).toHaveCount(0);
  await diesel.getByRole("button", { name: "Save diesel" }).click();
  await expect(diesel).toHaveCount(0);
  await page.reload();
  const row = page.locator(".diesel-record-table tbody tr").filter({ hasText: "QA compact pump" });
  await expect(row).toContainText("₹4,275");
  await page.setViewportSize({ width: 390, height: 844 });
  await row.getByRole("button", { name: /View/ }).click();
  await page.getByRole("dialog", { name: "Record details" }).getByRole("button", { name: "Edit record" }).click();
  const dieselEdit = page.getByRole("dialog", { name: "Edit diesel" });
  await expect(dieselEdit.getByRole("spinbutton", { name: /Rate/ })).toHaveValue("95");
  await dieselEdit.getByRole("spinbutton", { name: /Rate/ }).fill("100");
  await expect(dieselEdit.locator(".machinery-form-result output")).toHaveText("₹4,500");
  await dieselEdit.getByRole("button", { name: "Save changes" }).click();
  await page.reload();
  await expect(page.locator(".diesel-record-table tbody tr").filter({ hasText: "QA compact pump" })).toContainText("₹4,500");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
