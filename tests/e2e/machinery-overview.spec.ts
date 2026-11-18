import { expect, test } from "@playwright/test";

test("Machinery overview shows dated diesel and site machines with their recorded usage", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/machinery");
  await page.getByRole("button", { name: "Add Machine" }).click();
  const machineDialog = page.getByRole("dialog", { name: "Add Machine" });
  await machineDialog.getByLabel("Machine name").fill("QA water pump");
  await machineDialog.getByLabel("Machine type").fill("Pump");
  await machineDialog.getByRole("button", { name: "Save record" }).click();
  await expect(machineDialog).toHaveCount(0);

  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: "Record usage" }).click();
  const usage = page.getByRole("dialog", { name: "Record usage" });
  await usage.getByRole("combobox", { name: "Machine 1", exact: true }).selectOption({ label: "Excavator 01" });
  await usage.getByRole("spinbutton", { name: "Excavator 01 usage" }).fill("0");
  await usage.getByRole("combobox", { name: "Excavator 01 meter unit" }).selectOption("Hours");
  await usage.getByRole("button", { name: "+ Add machine" }).click();
  await usage.getByRole("combobox", { name: "Machine 2", exact: true }).selectOption({ label: "Concrete Mixer 01" });
  await usage.getByRole("spinbutton", { name: "Concrete Mixer 01 usage" }).fill("18.5");
  await usage.getByRole("combobox", { name: "Concrete Mixer 01 meter unit" }).selectOption("Hours");
  await usage.getByRole("button", { name: "Save usage" }).click();
  await expect(usage).toHaveCount(0);

  await page.goto("/tracking-groups/Machinery");
  const table = page.getByRole("table", { name: "" });
  await expect(page.getByRole("heading", { name: "Diesel", exact: true })).toBeVisible();
  await expect(page.getByText("Diesel filled")).toBeVisible();
  await expect(page.getByText("Fuel cost")).toBeVisible();
  await expect(table.getByRole("row").filter({ hasText: "Excavator 01" })).toContainText("0 h");
  await expect(table.getByRole("row").filter({ hasText: "Concrete Mixer 01" })).toContainText("18.5 h");
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" })).toContainText("No usage recorded");
  await page.screenshot({ path: "/private/tmp/constat-machinery-overview-desktop.png", fullPage: true });
  await page.reload();
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" })).toBeVisible();
  await page.getByRole("link", { name: /View diesel log/ }).click();
  await expect(page).toHaveURL(/\/diesel$/);
  await page.goBack();
  await page.getByRole("link", { name: /View usage records/ }).click();
  await expect(page).toHaveURL(/\/daily-machinery-usage$/);

  await page.goto("/tracking-groups/Machinery");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table.getByRole("row").filter({ hasText: "Concrete Mixer 01" })).toContainText("18.5 h");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/private/tmp/constat-machinery-overview-mobile.png", fullPage: true });
  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "dark"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({ path: "/private/tmp/constat-machinery-overview-mobile-dark.png", fullPage: true });
});
