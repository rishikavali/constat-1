import { expect, test } from "@playwright/test";
import { setReportingPreset } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("mobile expenses retain the shared period, filters, details and permitted actions", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/accounts");
  const period = page.getByRole("button", { name: /^Date range:/ });
  await setReportingPreset(page, "All time");
  await expect(page.getByRole("heading", { name: "Daily Expenses" })).toBeVisible();
  await expect(page.locator(".compact-record-stats")).toContainText("₹7,600");
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("combobox", { name: "Filter Category" }).selectOption({ label: "Diesel" });
  await expect(page.getByRole("button", { name: /Filters 1 active filters/ })).toBeVisible();
  await expect(page.locator(".expense-mobile-card")).toHaveCount(1);
  await expect(page.locator(".expense-mobile-card")).toContainText("1 attachment");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(period).toContainText("All time");
  const card = page.getByRole("button", { name: /View expense SITE-0002: Diesel purchase/ });
  await card.press("Enter");
  const detail = page.getByRole("dialog", { name: "Expense details" });
  await expect(detail).toContainText("SITE-0002");
  await expect(detail).toContainText("BILL-01");
  await expect(detail).toContainText("Expense");
  await expect(detail.getByAltText("Bill / receipt photo")).toBeVisible();
  await detail.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Actions for expense SITE-0002" }).click();
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await setReportingPreset(page, "30 days");
  await expect(page.locator(".compact-record-period")).toContainText(/Oct 2026/);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px overflow`).toBe(true);
  }
});

test("new sites start without categories and first-category creation returns to expense entry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/my-sites");
  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  const project = page.getByRole("dialog");
  await project.getByRole("textbox", { name: /^(Project|Site) name/ }).fill("Expense category fixture");
  await project.getByRole("textbox", { name: /^Site location/ }).fill("Demo only");
  await project.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("combobox", { name: "Current project" }).selectOption({ label: "Expense category fixture — Demo only" });
  await page.goto("/accounts");
  await page.getByRole("tab", { name: "Categories" }).click();
  await expect(page.getByRole("heading", { name: "No categories yet" })).toBeVisible();
  await expect(page.getByText("Create categories that suit your site.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add category" })).toHaveCount(1);
  await page.reload();
  await page.getByRole("tab", { name: "Categories" }).click();
  await expect(page.getByRole("heading", { name: "No categories yet" })).toBeVisible();
  await page.getByRole("tab", { name: "Expenses" }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const category = page.getByRole("dialog", { name: "Add Category" });
  await expect(category).toBeVisible();
  await category.getByLabel("Category name").fill("Travel fixture");
  await category.getByRole("button", { name: "Save record" }).click();
  const expense = page.getByRole("dialog", { name: "Add Expense" });
  await expect(expense).toBeVisible();
  await expect(expense.getByLabel("Category", { exact: false }).locator("option", { hasText: "Travel fixture" })).toHaveCount(1);
  await expense.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("tab", { name: "Categories" }).click();
  await expect(page.locator("tbody")).toContainText("Travel fixture");
  await page.getByRole("combobox", { name: "Current project" }).selectOption({ label: "Residential Tower — Hyderabad, Telangana" });
  await expect(page.locator("tbody")).toContainText("Diesel");
});

test("long expense text and amounts wrap without overflow in both themes", async ({ page }) => {
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const expense = db.accounts.find((row: { type: string }) => row.type === "Expense");
    db.accounts.push({
      ...expense,
      id: "fixture-long-expense",
      entryNumber: "SITE-9090",
      description: "A very long expense description for replacement parts and transport to the construction site",
      amount: 999999999,
    });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/accounts");
  await setReportingPreset(page, "All time");
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("radio", { name: theme }).click();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByRole("button", { name: /View expense SITE-9090/ })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme} ${width}px overflow`).toBe(true);
    }
  }
});
