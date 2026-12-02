import { expect, test } from "@playwright/test";
import { businessDay } from "../../src/lib/entry-edit-window";
import { displayDate, shiftDay } from "../../src/lib/format";
import { setReportingPreset } from "./helpers";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=", "base64");

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("mobile expense register keeps bills, legacy details and period-filtered totals", async ({ page }) => {
  await page.evaluate(({ latest, older }) => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const expense = db.accounts.find((row: { id: string }) => row.id === "account-expense");
    db.accounts = [expense];
    expense.date = latest;
    db.accounts.push({ ...expense, id: "expense-older", entryNumber: "SITE-0003", date: older,
      description: "Old transport expense", amount: 200, photo: "", reference: "LEGACY-02" });
    localStorage.setItem(key, JSON.stringify(db));
  }, { latest: businessDay(), older: shiftDay(businessDay(), -10) });
  await page.goto("/accounts");
  const table = page.locator(".daily-expenses-table");
  await setReportingPreset(page, "All time");
  await expect(table.locator("thead th")).toHaveText(["Sl. No.", "Date", "Description", "Amount (₹)", "Bill"]);
  await expect(table.locator("tfoot")).toContainText("₹7,800");
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await page.getByRole("button", { name: "Open bill" }).click();
  const bill = page.getByRole("dialog", { name: "Expense bill" });
  await expect(bill.getByAltText("Expense bill")).toBeVisible();
  await bill.locator(".modal-heading").getByRole("button", { name: "Close", exact: true }).click();
  const oldRow = table.getByRole("row", { name: /Old transport expense/ });
  await expect(oldRow.getByRole("cell").nth(4)).toHaveText("—");
  await oldRow.getByRole("button", { name: "View expense SITE-0003" }).press("Enter");
  const details = page.getByRole("dialog", { name: /^Expense ·/ });
  await expect(details).toContainText("LEGACY-02");
  await expect(details.getByRole("img")).toHaveCount(0);
  await details.locator(".record-view-actions").getByRole("button", { name: "Close" }).click();
  await setReportingPreset(page, "7 days");
  await expect(oldRow).toHaveCount(0);
  await expect(table.locator("tfoot")).toContainText("₹7,600");
  await setReportingPreset(page, "All time");
  await page.getByRole("textbox", { name: "Search expenses…" }).fill("Old transport");
  await expect(table.locator("tbody td").first()).toHaveText("1");
  await expect(table.locator("tfoot")).toContainText("₹200");
  await expect(page.getByRole("link", { name: "Account history" })).toHaveCount(0);
  await page.goto("/accounts/history");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to dashboard" })).toBeVisible();
});

test("recording without categories requires a valid bill and keeps the draft on a bad photo", async ({ page }) => {
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    db.accounts = [];
    db.accountCategories = [];
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/accounts");
  await page.getByRole("button", { name: "Record expense" }).first().click();
  const form = page.getByRole("dialog", { name: "Record expense" });
  const save = form.getByRole("button", { name: "Save expense" });
  await expect(form.getByRole("textbox", { name: /^Date/ })).toHaveValue(displayDate(businessDay()));
  await expect(form.locator("fieldset .field")).toHaveCount(4);
  await form.getByLabel("Amount (₹)").fill("-1200");
  await form.getByLabel("Description").fill("Centring crew travel");
  await expect(save).toBeDisabled();
  await form.getByLabel("Amount (₹)").fill("1200.50");
  await expect(save).toBeDisabled();
  const bill = form.getByLabel("Bill photo or PDF", { exact: true });
  await bill.setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("bad photo") });
  await expect(form.getByRole("alert")).toContainText("Choose a different photo.");
  await expect(form.getByLabel("Amount (₹)")).toHaveValue("1200.50");
  await expect(form.getByLabel("Description")).toHaveValue("Centring crew travel");
  await expect(save).toBeDisabled();
  await bill.setInputFiles({ name: "bill.png", mimeType: "image/png", buffer: png });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(form).toBeHidden();
  await page.reload();
  const row = page.locator(".daily-expenses-table tbody tr").filter({ hasText: "Centring crew travel" });
  await expect(row).toContainText("₹1,200.5");
  await row.getByRole("button", { name: "Open bill" }).click();
  await expect(page.getByRole("dialog").getByAltText("Expense bill")).toBeVisible();
});

test("long expense descriptions wrap and the footer includes rows on the next page", async ({ page }) => {
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const expense = db.accounts.find((row: { type: string }) => row.type === "Expense");
    for (let index = 1; index <= 16; index++) {
      db.accounts.push({ ...expense, id: `expense-${index}`, entryNumber: `SITE-90${String(index).padStart(2, "0")}`,
        description: "Replacement equipment and transport to the southern site access road", amount: 125000 });
    }
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/accounts");
  await setReportingPreset(page, "All time");
  await page.getByRole("textbox", { name: "Search expenses…" }).fill("Replacement equipment");
  const table = page.locator(".daily-expenses-table");
  await expect(table.locator("tfoot")).toContainText("₹20,00,000");
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(table.locator("tbody td").first()).toHaveText("16");
  await expect(table.locator("tfoot")).toContainText("₹20,00,000");
  for (const theme of ["Light", "Dark"]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("radio", { name: theme }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const scrollLeft = await table.locator(".table-scroll").evaluate(element => {
        element.scrollLeft = element.scrollWidth;
        const position = element.scrollLeft;
        element.scrollLeft = 0;
        return position;
      });
      expect(scrollLeft, `${theme} ${width}px expense table should scroll`).toBeGreaterThan(0);
      const pageWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      expect(pageWidth, `${theme} ${width}px page overflow`).toBeLessThanOrEqual(width);
      await expect(table.getByRole("button", { name: /^View expense/ }).first()).toBeVisible();
    }
  }
});
