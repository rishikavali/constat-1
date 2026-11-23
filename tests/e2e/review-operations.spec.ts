import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";

async function demo(page: Page, role: "Super Admin" | "Employee" = "Super Admin") {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: `Explore as ${role}` }).click();
  await expect(page.getByRole("heading", { name: "On site", exact: true })).toBeVisible();
  await expect(page.getByRole("banner").getByText("Demo", { exact: true })).toBeVisible();
}

test("expense reports preserve filters and export beyond the visible page", async ({ page }) => {
  await demo(page);
  await page.evaluate(day => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const expense = db.accounts.find(row => row.id === "account-expense")!;
    for (let index = 0; index < 16; index++) {
      db.accounts.push({ ...expense, id: `export-qa-${index}`, date: day, amount: 10, photo: "",
        description: index === 0 ? "=1+2 QA export" : `QA export ${index}`, entryNumber: `QA-${index}` });
    }
    db.accounts.push({ ...expense, id: "export-excluded-qa", entryNumber: "QA-excluded", amount: 400, description: "Other expense" });
    localStorage.setItem(key, JSON.stringify(db));
  }, today());
  await page.goto("/accounts?period=Today");
  await page.getByRole("textbox", { name: "Search expenses…" }).fill("QA export");
  await expect(page.locator(".daily-expenses-table tbody tr")).toHaveCount(15);
  await expect(page.locator(".daily-expenses-table tfoot")).toContainText("₹160");
  await expect(page.getByRole("button", { name: "Export", exact: true })).toHaveCount(0);
  await page.goto("/data");
  await page.getByRole("combobox", { name: "Report", exact: true }).selectOption({ label: "Daily Expenses" });
  const dateControl = page.getByRole("button", { name: /Report date range/ });
  await dateControl.click();
  await page.getByRole("menuitem", { name: "Custom" }).click();
  const range = page.getByRole("dialog", { name: "Custom date range" });
  for (const field of ["From", "To"]) await range.getByLabel(field, { exact: true }).fill(today());
  await range.getByRole("button", { name: "Apply" }).click();
  await expect(range).toBeHidden();
  await expect(dateControl).toBeFocused();
  const reportSearch = page.getByRole("textbox", { name: "Search report records" });
  await reportSearch.fill("QA export");
  const preview = page.getByRole("region", { name: "Report preview" });
  await expect(preview.locator("dd")).toContainText(["Daily Expenses", "Residential Tower", displayDate(today()), "QA export", "16", "₹160"]);
  const exportButton = page.getByRole("button", { name: "Export report", exact: true });
  const csvDownload = page.waitForEvent("download");
  await exportButton.click();
  const csv = await readFile((await (await csvDownload).path())!, "utf8");
  expect(csv).toContain('"Daily Expenses"');
  expect(csv).toContain('"Site","Residential Tower');
  expect(csv).toContain(displayDate(today()));
  expect(csv.split("\r\n").filter(line => /^"\d+",/.test(line))).toHaveLength(16);
  expect(csv).toContain(`"'=1+2 QA export"`);
  expect(csv).toContain("₹160");
  expect(csv).not.toContain("Other expense");
  const format = page.getByRole("combobox", { name: "Format", exact: true });
  await format.selectOption("xlsx");
  const excelDownload = page.waitForEvent("download");
  await exportButton.click();
  const excel = await excelDownload;
  expect(excel.suggestedFilename()).toBe("daily-expenses.xlsx");
  const file = (await excel.path())!;
  const xml = execFileSync("unzip", ["-p", file, "xl/worksheets/sheet1.xml"], { encoding: "utf8" });
  const strings = execFileSync("unzip", ["-p", file, "xl/sharedStrings.xml"], { encoding: "utf8" });
  expect(strings).toContain("QA export 15");
  expect(strings).toContain("₹160");
  expect(strings).not.toContain("Other expense");
  expect(xml.match(/<c r="A\d+"><v>\d+<\/v><\/c>/g)).toHaveLength(16);
  expect(xml).not.toContain("<f>");
  await format.selectOption("pdf");
  const openedReport = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Print / Save as PDF" }).click();
  const printable = await openedReport;
  await expect(printable.getByRole("heading", { name: "Daily Expenses" })).toBeVisible();
  await expect(printable.locator("tbody tr:not(.report-total)")).toHaveCount(16);
  await expect(printable.locator(".report-ending > tr")).toHaveCount(2);
  await expect(printable.locator(".report-total")).toContainText("₹160");
  await printable.emulateMedia({ media: "print" });
  await expect(printable.locator(".report-ending")).toHaveCSS("break-inside", "avoid");
  await printable.close();
  await reportSearch.fill("missing expense entry");
  await expect(preview).toContainText("No matching records.");
  await expect(page.getByRole("button", { name: "Print / Save as PDF" })).toBeDisabled();
});

test("record attachments have a keyboard-close viewer with zoom, fit and download", async ({ page }) => {
  await demo(page);
  await page.goto("/accounts?period=All+time");
  await page.getByRole("button", { name: "View expense SITE-0002" }).click();
  const record = page.getByRole("dialog", { name: /^Expense ·/ });
  await expect(record).not.toContainText("Enter the details below");
  const thumbnail = record.getByRole("button", { name: "Open expense bill" });
  await thumbnail.click();
  const viewer = page.getByRole("dialog", { name: "Expense bill" });
  await expect(viewer.getByAltText("Expense bill")).toBeVisible();
  await expect(viewer).not.toContainText("Required fields");
  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await expect(viewer.locator(".record-attachment-image")).toHaveClass(/is-zoomed/);
  await viewer.getByRole("button", { name: "Fit to screen" }).click();
  const downloaded = page.waitForEvent("download");
  await viewer.getByRole("button", { name: "Download", exact: true }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/Expense bill\.(jpeg|png|webp)/);
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(thumbnail).toBeFocused();
});

test("daily report PDF uses the chosen site day and permitted sections", async ({ page }) => {
  await demo(page, "Employee");
  await expect(page.getByRole("button", { name: "Daily report PDF" })).toHaveCount(0);
  await page.goto("/data");
  await expect(page.getByRole("combobox", { name: "Report", exact: true })).toHaveValue("daily");
  await expect(page.getByRole("button", { name: "Export All Data" })).toHaveCount(0);
  const chosenDay = shiftDay(today(), -1);
  await page.getByRole("textbox", { name: "Report date", exact: true }).fill(displayDate(chosenDay));
  await expect(page.getByRole("region", { name: "Report preview" })).toContainText(displayDate(chosenDay));
  const report = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Print / Save as PDF" }).click();
  const printable = await report;
  await expect(printable.getByRole("heading", { name: "Daily site report" })).toBeVisible();
  await expect(printable.locator("body")).toContainText(displayDate(chosenDay));
  for (const title of ["Employee attendance", "Labour", "Work executed", "Machinery usage", "Work Diary"])
    await expect(printable.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect(printable.locator("body")).not.toContainText(/₹|Rate|Total value/);
  await printable.close();
});

test("missing daily sections open the correct dated entry forms", async ({ page }) => {
  await demo(page);
  const date = shiftDay(today(), -9);
  const path = `/dashboard?tab=daily-report&reportSite=project-demo&reportDate=${date}`;
  for (const [action, title, label] of [
    ["Mark attendance", "Mark attendance", "Attendance date"],
    ["Record work", "Record daily work quantities", "Date"],
    ["Record usage", "Record usage", "Date"],
    ["Add diary note", "Add Work Diary", "Date"],
  ]) {
    await page.goto(path);
    await page.getByRole("region", { name: "On site", exact: true }).getByRole("link", { name: action, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await expect(dialog.getByRole("textbox", { name: new RegExp(`^${label}`) })).toHaveValue(displayDate(date));
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(dialog).toBeHidden();
  }
});

test("daily work, stores and machinery batches keep blank or existing rows untouched", async ({ page }) => {
  await demo(page);
  const date = shiftDay(today(), -8);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const earthWork = db.customTrackingDefinitions.find(row => row.id === "demo-earth-work")!;
    db.customTrackingDefinitions.push({ ...earthWork, id: "qa-work-batch", name: "QA Drainage",
      parameters: earthWork.parameters?.map(field => field.dataType === "number" ? { ...field, unit: "running ft" } : field) });
    db.trackingWorkspaces.find(workspace => workspace.projectId === earthWork.projectId)!.customItems.push({
      definitionId: "qa-work-batch", group: "Daily Work",
    });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/stores?tab=usage&period=All+time");
  await page.getByRole("button", { name: "Daily batch" }).click();
  const stores = page.getByRole("dialog", { name: "Record daily store usage" });
  await stores.getByRole("textbox", { name: /^Date/ }).fill(date);
  const itemPickers = stores.getByRole("combobox", { name: /^Usage for/ });
  expect(await itemPickers.count()).toBeGreaterThanOrEqual(2);
  await itemPickers.nth(0).selectOption("Yes");
  await itemPickers.nth(1).selectOption("No");
  await stores.getByRole("button", { name: "Save 2 records" }).click();
  await expect(stores).toBeHidden();
  await page.reload();
  await expect(page.locator(".stores-usage-table tbody tr").filter({ hasText: displayDate(date) })).toHaveCount(2);
  await page.getByRole("button", { name: "Daily batch" }).click();
  await stores.getByRole("textbox", { name: /^Date/ }).fill(date);
  await expect(stores.getByText(/^Already recorded/)).toHaveCount(2);
  await stores.getByRole("button", { name: "Cancel" }).click();

  await page.goto("/work-log?period=All+time");
  await page.getByRole("button", { name: "Daily batch" }).click();
  const work = page.getByRole("dialog", { name: "Record daily work quantities" });
  await work.getByRole("textbox", { name: /^Date/ }).fill(date);
  const qty = work.getByRole("spinbutton", { name: /Quantity for Earth Work/ });
  await qty.fill("-2");
  await work.getByRole("spinbutton", { name: /Quantity for QA Drainage \(running ft\)/ }).fill("12.5");
  await work.getByRole("button", { name: "Save 2 records" }).click();
  await expect(work.getByText("Quantity executed must be 0 or greater")).toBeVisible();
  await qty.fill("7.5");
  await work.getByRole("button", { name: "Save 2 records" }).click();
  await expect(work).toBeHidden();
  await page.reload();
  const workRows = page.locator(".work-sheet-register tbody tr").filter({ hasText: displayDate(date) });
  await expect(workRows).toHaveCount(2);
  await expect(workRows.filter({ hasText: "Earth Work" })).toContainText("7.5");
  await expect(workRows.filter({ hasText: "QA Drainage" })).toContainText(/12.5.*running ft/);

  await page.goto("/daily-machinery-usage?period=All+time");
  await page.getByRole("button", { name: "Daily batch" }).click();
  const usage = page.getByRole("dialog", { name: "Record daily machinery usage" });
  await usage.getByRole("textbox", { name: /^Date/ }).fill(date);
  const excavator = usage.locator(".daily-batch-row").filter({ hasText: "Excavator 01" });
  const mixer = usage.locator(".daily-batch-row").filter({ hasText: "Concrete Mixer 01" });
  await excavator.getByRole("spinbutton", { name: /Opening meter/ }).fill("20.5");
  await excavator.getByRole("spinbutton", { name: /Closing meter/ }).fill("19");
  await mixer.getByRole("spinbutton", { name: /Opening meter/ }).fill("5");
  await mixer.getByRole("spinbutton", { name: /Closing meter/ }).fill("5");
  await usage.getByRole("button", { name: "Save 2 records" }).click();
  await expect(usage.getByText(/Closing meter must be greater/)).toBeVisible();
  await excavator.getByRole("spinbutton", { name: /Closing meter/ }).fill("22");
  await expect(excavator.getByText("Calculated usage · 1.5 h")).toBeVisible();
  await usage.getByRole("button", { name: "Save 2 records" }).click();
  await expect(usage).toBeHidden();
  await page.reload();
  const saved = page.locator(".machinery-usage-records-table tbody tr").filter({ hasText: displayDate(date) });
  await expect(saved).toHaveCount(2);
  await expect(saved.filter({ hasText: "Concrete Mixer 01" })).toContainText("0 h");
  await expect(saved.filter({ hasText: "Excavator 01" })).toContainText("1.5 h");
});

test("Pricing uses the landing gold accent and explains first-site setup", async ({ page }) => {
  await page.goto("/");
  const gradient = await page.locator(".landing-pricing-accent").evaluate(button => getComputedStyle(button).backgroundImage);
  expect(gradient).toContain("linear-gradient(");

  await page.goto("/pricing");
  const panel = page.getByRole("region", { name: "Still wondering if it’s worth it?" });
  const cta = panel.getByRole("link", { name: "Set up your first site" });
  await expect(panel).toHaveCSS("background-image", gradient);
  await expect(panel).toHaveCSS("animation-name", "none");
  await expect(cta).toHaveCSS("background-color", "rgb(17, 17, 17)");
  await expect(cta).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(cta).toHaveAttribute("href", "/subscribe");
  await expect(page.getByRole("main")).toContainText("₹2,999");
  await cta.click();
  await expect(page.getByRole("heading", { name: "Start your first site." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue to payment" })).toBeVisible();
});
