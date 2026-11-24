import { expect, test, type Page } from "@playwright/test";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";
import { login, reportingDateTrigger, setReportingPreset } from "./helpers";

const newest = today();
const oldest = shiftDay(newest, -29);
const previousWeek = shiftDay(newest, -7);

async function applyRange(page: Page, from: string, to: string) {
  const dialog = (await setReportingPreset(page, "Custom"))!;
  await dialog.getByLabel("From", { exact: true }).fill(displayDate(from));
  await dialog.getByLabel("To", { exact: true }).fill(displayDate(to));
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expectRange(page, from, to);
}

function expectRange(page: Page, from: string, to: string) {
  return expect(reportingDateTrigger(page)).toHaveAccessibleName(new RegExp(`Custom, ${displayDate(from)} – ${displayDate(to)}`));
}

async function seedSites(page: Page) {
  await login(page);
  await page.evaluate(({ dates, firstDay }) => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const site = db.projects[0];
    site.startDate = firstDay;
    db.projects.push({ ...site, id: "navigation-second-site", name: "Navigation QA second site", location: "Local" });
    const mark = db.attendance[0];
    db.attendance = dates.map(date => ({ ...mark, id: `history-mark-${date}`, date, status: "Present" }));
    localStorage.setItem(key, JSON.stringify(db));
  }, { dates: Array.from({ length: 30 }, (_, index) => shiftDay(newest, -index)), firstDay: shiftDay(oldest, -5) });
}

test("machine drill-down keeps the date range and drops the old machine on site switch", async ({ page }) => {
  await seedSites(page);
  await page.goto("/tracking-groups/Machinery");
  await applyRange(page, previousWeek, newest);
  const machine = page.getByRole("region", { name: "Machinery Usage", exact: true }).getByRole("link").nth(1);
  const machineName = (await machine.textContent())!.trim();
  await machine.click();
  await expect(page).toHaveURL(/\/daily-machinery-usage\?/);
  await expectRange(page, previousWeek, newest);
  await expect(page.locator(".machinery-register-filter")).toContainText(machineName);
  const table = page.getByRole("region", { name: "Records table" });
  await expect(table.locator("tbody tr").first()).toContainText(machineName);
  const search = page.getByRole("textbox", { name: "Search records…" });
  await search.fill("no such machine");
  await expect(page.getByText("No matching records", { exact: true })).toBeVisible();
  await search.fill(machineName);
  const firstRecord = table.getByRole("button", { name: /View .* usage on/ }).first();
  await firstRecord.click();
  await expect(page.getByRole("dialog")).toContainText(machineName);
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(search).toHaveValue(machineName);
  const project = page.getByRole("combobox", { name: "Current project" }).filter({ visible: true });
  await project.selectOption("navigation-second-site");
  await expect(project).toHaveValue("navigation-second-site");
  await expectRange(page, previousWeek, newest);
  await expect(page.locator(".machinery-register-filter")).toHaveCount(0);
  await expect(table.getByText(machineName, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No entries yet." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record first usage", exact: true })).toBeVisible();
});

test("day details restore attendance search, pagination and scroll with Back and Forward", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 650 });
  await seedSites(page);
  await page.goto("/tracking-groups/Attendance");
  await applyRange(page, oldest, newest);
  await page.getByRole("link", { name: "Employee attendance", exact: true }).click();
  await expect(page).toHaveURL(/\/attendance\?/);
  await expectRange(page, oldest, newest);
  const search = page.getByRole("textbox", { name: "Search attendance…" });
  const historyLength = await page.evaluate(() => history.length);
  const year = newest.slice(0, 4);
  await search.pressSequentially(year);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  await page.getByRole("button", { name: "Next page" }).click();
  const row = page.locator(".attendance-days-table tbody tr").last().getByRole("button", { name: "View record" });
  await row.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => scrollY);
  expect(scroll).toBeGreaterThan(0);
  await row.click();
  await expect(page.getByRole("button", { name: "Back to records" })).toBeVisible();
  await page.goBack();
  await expect(search).toHaveValue(year);
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(scroll, 0);
  await page.goForward();
  await expect(page.getByRole("button", { name: "Back to records" })).toBeVisible();
  await page.getByRole("button", { name: "Back to records" }).click();
  await expect(search).toHaveValue(year);
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(scroll, 0);
  await page.goBack();
  await expect(page).toHaveURL(/\/tracking-groups\/Attendance/);
  await page.goForward();
  await expect(search).toHaveValue(year);
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
});

test("closing a linked Site Issue leaves the filtered register as the current entry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto("/tracking-groups/Site%20Operations");
  await applyRange(page, previousWeek, newest);
  const summary = page.locator("#site-issues-summary-heading").locator("..").locator("..");
  const link = summary.locator("tbody").getByRole("link").first();
  const title = (await link.textContent())!.trim();
  await link.click();
  const details = page.getByRole("dialog", { name: title });
  await expect(details).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has("issue")).toBe(false);
  await expectRange(page, previousWeek, newest);
  await page.reload();
  await expect(details).toHaveCount(0);
  const search = page.getByRole("textbox", { name: "Search site issues…" });
  await search.fill(title);
  await page.getByRole("button", { name: `View ${title}`, exact: true }).click();
  await expect(details).toBeVisible();
  await page.goBack();
  await expect(search).toHaveValue(title);
  await expect(details).toHaveCount(0);
  await expectRange(page, previousWeek, newest);
});

test("Materials and Work Log drill-downs retain the exact date range on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto("/tracking-groups/Materials");
  await applyRange(page, previousWeek, newest);
  await page.getByRole("link", { name: "Steel", exact: true }).click();
  await expect(page).toHaveURL(/\/steel\?/);
  await expectRange(page, previousWeek, newest);
  const table = page.getByRole("region", { name: "Records table" });
  const materialRecord = table.getByRole("button", { name: /^View / }).first();
  await materialRecord.click();
  const materialDetail = page.getByRole("dialog", { name: "Steel entry", exact: true });
  await expect(materialDetail).toBeVisible();
  await page.goBack();
  await expect(materialRecord).toBeVisible();
  await expect(materialDetail).toHaveCount(0);
  await expectRange(page, previousWeek, newest);
  await page.goForward();
  await expect(materialDetail).toBeVisible();
  await materialDetail.getByRole("button", { name: "Close", exact: true }).last().click();

  await page.goto("/work-activities");
  await expectRange(page, previousWeek, newest);
  const workSummary = page.locator('section[aria-labelledby="work-log-sheet-heading"]');
  const itemLink = workSummary.getByRole("link", { name: /Earth\s*Work/i }).filter({ visible: true });
  const itemName = (await itemLink.textContent())!.trim();
  await itemLink.click();
  await expect(page).toHaveURL(/\/work-log\?/);
  await expectRange(page, previousWeek, newest);
  await expect(page.locator(".work-sheet-filter")).toContainText(itemName);
  const workRecord = table.getByRole("button", { name: /^View / }).first();
  await workRecord.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(workRecord).toBeVisible();

  const search = page.getByRole("textbox", { name: "Search work entries…" });
  await search.fill("no such work");
  await expect(page.getByText("No matching records", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(page.locator(".work-sheet-filter")).toHaveCount(0);
  await expect(search).toHaveValue("");
  await expectRange(page, previousWeek, newest);
  await expect(table).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a missing linked record can be dismissed without losing the date range", async ({ page }) => {
  await login(page);
  await page.goto(`/issues?status=Open&issue=missing-record&period=Custom&from=${previousWeek}&to=${newest}`);
  await expect(page.getByText("This issue is unavailable.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(page).toHaveURL(/\/issues\?status=Open&period=Custom/);
  await expectRange(page, previousWeek, newest);
  await expect(page.getByRole("tab", { name: /^Open/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Records table" })).toBeVisible();
});
