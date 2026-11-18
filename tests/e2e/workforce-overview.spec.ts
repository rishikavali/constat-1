import { expect, test } from "@playwright/test";

test("Workforce overview groups attendance and totals saved labour days", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/non-technical-employees");
  await page.getByRole("button", { name: "Add Employee" }).first().click();
  const addEmployee = page.getByRole("dialog", { name: "Add Employee" });
  await addEmployee.getByLabel("Name").fill("QA labour coordinator");
  await addEmployee.getByLabel("Designation").fill("Labour coordinator");
  await addEmployee.getByRole("button", { name: "Save record" }).click();
  await expect(addEmployee).toHaveCount(0);

  await page.goto("/tracking-groups/Attendance");
  await expect(page.getByRole("heading", { name: "Employee attendance" })).toBeVisible();
  await page.getByRole("combobox", { name: "Date range" }).selectOption("7 days");
  const employeeTable = page.locator(".workforce-overview-table");
  await expect(employeeTable.getByRole("row", { name: /Technical employees/ })).toBeVisible();
  await expect(employeeTable.getByRole("row", { name: /Non-technical employees/ })).toBeVisible();
  await expect(employeeTable.getByRole("row").filter({ hasText: "QA labour coordinator" })).toContainText("0");
  await expect(employeeTable.getByRole("row").filter({ hasText: "Ravi Kumar" })).toContainText("7");
  await expect(page.getByText("406 person-days")).toBeVisible();
  await page.screenshot({ path: "/private/tmp/constat-workforce-overview-desktop.png", fullPage: true });
  await page.getByRole("combobox", { name: "Date range" }).selectOption("Today");
  await expect(employeeTable.getByRole("row").filter({ hasText: "Ravi Kumar" })).toContainText("1");
  await expect(page.getByText("63 workers")).toBeVisible();
  await page.getByRole("combobox", { name: "Date range" }).selectOption("7 days");

  await page.reload();
  await expect(employeeTable.getByRole("row").filter({ hasText: "QA labour coordinator" })).toBeVisible();
  await page.getByRole("link", { name: /View attendance/ }).click();
  await expect(page).toHaveURL(/\/attendance$/);
  await page.goBack();
  await page.getByRole("link", { name: /View labour records/ }).click();
  await expect(page).toHaveURL(/\/labour$/);

  await page.goto("/tracking-groups/Attendance");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/private/tmp/constat-workforce-overview-mobile.png", fullPage: true });
  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "dark"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/private/tmp/constat-workforce-overview-mobile-dark.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: "/private/tmp/constat-workforce-overview-desktop-dark.png", fullPage: true });
});
