import { expect, test, type Page } from "@playwright/test";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import { login, openWorkEntry, setReportingPreset, setTrackingPermission } from "./helpers";

async function openDemo(page: Page, role: "Super Admin" | "Employee" = "Super Admin") {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: `Explore as ${role}` }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Site standing" })).toBeVisible();
}

async function customPeriod(page: Page, from: string, to: string) {
  const dialog = (await setReportingPreset(page, "Custom"))!;
  await dialog.getByLabel("From", { exact: true }).fill(from);
  await dialog.getByLabel("To", { exact: true }).fill(to);
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog).toBeHidden();
}

test("an individual attendance correction and deletion leave the rest of the day intact", async ({ page }) => {
  await openDemo(page);
  const date = today();
  await page.goto(`/attendance?employeeId=employee-0&period=Today`);
  await expect(page.getByRole("columnheader")).toHaveText(["Sl. No.", "Date", "Attendance"]);
  const row = page.locator(".attendance-days-table tbody tr").first();
  await expect(row).toContainText("Present");
  await row.getByRole("button", { name: /View attendance for Ravi Kumar/ }).press("Enter");
  const detail = page.getByRole("dialog", { name: `Ravi Kumar · ${displayDate(date)}` });
  await expect(detail.getByText("Created", { exact: false })).toHaveCount(1);
  await expect(detail).not.toContainText("Technical employees");
  await detail.getByRole("button", { name: "Edit record" }).click();
  const editor = page.getByRole("dialog", { name: "Edit attendance · Ravi Kumar" });
  await editor.getByLabel("Attendance").selectOption("Absent");
  await editor.getByLabel("Notes").fill("Corrected individual QA mark");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(detail.getByText("Corrected individual QA mark")).toBeVisible();
  await expect(row).toContainText("Absent");
  await detail.getByRole("button", { name: "Delete record" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Ravi Kumar");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(detail).toContainText("Corrected individual QA mark");
  await detail.getByRole("button", { name: "Delete record" }).click();
  await confirm.getByRole("button", { name: "Delete record" }).click();
  await expect(row).toContainText("Not recorded");
  await page.reload();
  await row.getByRole("button", { name: /View attendance for Ravi Kumar/ }).click();
  await expect(detail).toContainText("Not recorded");
  await expect(detail.getByRole("button", { name: /Edit record|Delete record/ })).toHaveCount(0);
  await detail.locator(".record-view-actions").getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("link", { name: "Clear filter" }).click();
  await expect(page).toHaveURL(/\/attendance\?period=Today$/);
  await expect(row.locator("td").nth(2)).toHaveText("3");
  await expect(row.locator("td").nth(3)).toHaveText("2");
});

test("an employee with attendance view access cannot edit or delete the individual mark", async ({ page }) => {
  await openDemo(page);
  await page.goto("/users");
  await page.getByRole("tab", { name: "Employees", exact: true }).click();
  await page.getByRole("button", { name: "Tracking access", exact: true }).click();
  const access = page.getByRole("dialog", { name: "Tracking access" });
  await access.getByRole("button", { name: /Workforce/ }).click();
  await setTrackingPermission(access, "Daily Attendance", "View only");
  await access.getByRole("button", { name: "Save tracking access" }).click();
  await expect(access).toBeHidden();
  await login(page, "siteemployee");
  await page.goto("/attendance?employeeId=employee-0&period=Today");
  await page.getByRole("button", { name: /View attendance for Ravi Kumar/ }).first().click();
  const detail = page.getByRole("dialog", { name: /Ravi Kumar ·/ });
  await expect(detail.getByText("Present", { exact: true })).toBeVisible();
  await expect(detail.getByRole("button", { name: /Edit record|Delete record/ })).toHaveCount(0);
});

test("Accounts totals include all matching expenses while the preview links its newest five", async ({ page }) => {
  await openDemo(page);
  const date = today();
  await page.evaluate((day) => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const original = db.accounts.find((row: { id: string }) => row.id === "account-expense");
    for (const index of [1, 2, 3, 4, 5, 6]) {
      const stamp = `${day}T03:0${index}:00.000Z`;
      db.accounts.push({ ...original, id: `qa-expense-${index}`, description: `QA site supplies ${index}`,
        entryNumber: `QA-${index}`, date: day, amount: 10 * index, photo: "", createdAt: stamp, updatedAt: stamp });
    }
    localStorage.setItem(key, JSON.stringify(db));
  }, date);
  await page.goto("/tracking-groups/Accounts?period=Today");
  const card = page.getByRole("region", { name: "Daily Expenses" });
  await expect(card.getByText("Total expenses", { exact: true })).toBeVisible();
  await expect(card.getByText("₹7,810", { exact: true })).toBeVisible();
  await expect(card.locator("tbody tr")).toHaveCount(5);
  await expect(card.locator("tbody tr").first()).toContainText("QA site supplies 6");
  await expect(card.locator("tbody tr").last()).toContainText("QA site supplies 2");
  await card.getByRole("link", { name: "QA site supplies 4" }).click();
  await expect(page).toHaveURL(/\/accounts\?expense=qa-expense-4&period=Today/);
  const detail = page.getByRole("dialog", { name: `Expense · ${displayDate(date)}` });
  await expect(detail).toContainText("QA site supplies 4");
  await expect(detail).toContainText("₹40");
  await detail.locator(".record-view-actions").getByRole("button", { name: "Close", exact: true }).click();
  await expect(detail).toBeHidden();
  await page.goto("/tracking-groups/Accounts?period=Today");
  const emptyDay = shiftDay(date, -10);
  await customPeriod(page, emptyDay, emptyDay);
  await expect(card).toContainText("No expenses recorded in this period.");
  await card.getByRole("link", { name: "Daily Expenses", exact: true }).click();
  await expect(page).toHaveURL(/\/accounts\?period=Custom&from=/);
});

test("material closing stock is independent of the start date and follows the end date", async ({ page }) => {
  await openDemo(page);
  const date = today();
  await page.goto("/tracking-groups/Materials?period=Today");
  const steel = page.getByRole("region", { name: "Steel", exact: true });
  const balance = steel.locator(".material-closing-stock");
  await expect(balance).toContainText(`Stock as of ${displayDate(date)}`);
  await expect(balance).toContainText("25 tonnes");
  await customPeriod(page, shiftDay(date, -6), date);
  await expect(balance).toContainText("25 tonnes");
  const yesterday = shiftDay(date, -1);
  await customPeriod(page, yesterday, yesterday);
  await expect(balance).toContainText(`Stock as of ${displayDate(yesterday)}`);
  await expect(balance).toContainText("42 tonnes");
  await expect(steel).toContainText("No records for this period.");
});

test("Work Sheet item management and readable dates work on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openDemo(page);
  await page.goto("/work-log?period=Today");
  const toolbar = page.locator(".register-toolbar");
  const items = toolbar.getByRole("tab", { name: "Work items", exact: true });
  await expect(items).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Add entry" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add work item", exact: true })).toHaveCount(0);
  await items.click();
  await toolbar.getByRole("button", { name: "Add work item" }).click();
  const add = page.getByRole("dialog", { name: "Add work item" });
  await expect(add).toBeVisible();
  await add.getByRole("button", { name: "Cancel", exact: true }).click();
  await toolbar.getByRole("tab", { name: "Entries", exact: true }).click();
  const record = await openWorkEntry(page, "Earth Work");
  const date = record.getByRole("textbox", { name: /^Date/ });
  await expect(date).toHaveValue(displayDate(today()));
  await date.fill("11/22/2026");
  expect(await date.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false);
  await date.fill(shiftDay(today(), -1));
  await date.press("Tab");
  await expect(date).toHaveValue(displayDate(shiftDay(today(), -1)));
  const calendar = record.getByLabel("Choose date", { exact: true });
  await calendar.fill(today(), { force: true });
  await expect(date).toHaveValue(displayDate(today()));
  await expect(record.getByRole("button", { name: "Save entry" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
