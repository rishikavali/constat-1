import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";

const reportSelector = (page: Page) => page.getByRole("combobox", { name: "Report", exact: true });

test("Dashboard, Daily Expenses and the report preview identify separate cost sources", async ({ page }, info) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const diesel = page.getByRole("region", { name: "Diesel cost", exact: true });
  const expenses = page.getByRole("region", { name: "Recorded daily expenses", exact: true });
  const scope = "Daily Expenses entries only. Diesel Log has its own total.";
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(diesel.getByText("From Diesel Log", { exact: true })).toBeVisible();
    await expect(diesel.getByText("₹59,945", { exact: true })).toBeVisible();
    await expect(expenses.getByText("From the Daily Expenses register", { exact: true })).toBeVisible();
    await expect(expenses.getByText("₹12,430", { exact: true })).toBeVisible();
    await page.locator(".dashboard-core-stats").screenshot({ path: info.outputPath(`diesel-source-${width}.png`) });
    await expenses.screenshot({ path: info.outputPath(`expenses-source-${width}.png`) });
  }
  await expenses.getByRole("link").click();
  await expect(page.getByText(scope, { exact: true })).toBeVisible();
  await expect(page.locator(".daily-expenses-table tfoot")).toContainText("₹12,430");
  await page.locator(".records-heading").screenshot({ path: info.outputPath("daily-expenses-heading.png") });
  await page.goto("/data");
  await reportSelector(page).selectOption("accounts");
  const preview = page.getByRole("region", { name: "Report preview" });
  await expect(preview.getByText(scope, { exact: true })).toBeVisible();
  await expect(preview).toContainText("₹12,430");
  await preview.screenshot({ path: info.outputPath("daily-expenses-preview.png") });
  await reportSelector(page).selectOption("diesel");
  await expect(preview).not.toContainText(scope);
  await expect(preview).toContainText("₹59,945");
});

test("On site opens the selected day's preview and sidebar search finds Reports in Data Management", async ({ page }, info) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const card = page.locator(".dashboard-daily-report");
  const action = card.getByRole("link", { name: "View daily report", exact: true });
  const yesterday = shiftDay(today(), -1);
  await card.getByRole("button", { name: "Next day" }).click();
  await expect(action).toHaveCount(0);
  await card.getByLabel("Choose report date").fill(yesterday);
  await expect(action).toBeVisible();
  for (const width of [390, 900, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(action).toBeInViewport();
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await card.locator(".daily-report-header").screenshot({ path: info.outputPath(`report-action-${width}.png`) });
  }
  await action.click();
  await expect(reportSelector(page)).toHaveValue("daily");
  const preview = page.getByRole("region", { name: "Report preview" });
  await expect(preview).toBeInViewport();
  await expect(preview).toContainText("Daily site report");
  await expect(preview).toContainText("Residential Tower");
  await expect(preview).toContainText(displayDate(yesterday));
  const reportDate = page.getByRole("textbox", { name: "Report date", exact: true });
  await expect(reportDate).toHaveValue(displayDate(yesterday));
  await page.goBack();
  await expect(card.getByLabel("Choose report date")).toHaveValue(yesterday);
  const sidebar = page.locator("#workspace-sidebar");
  const search = sidebar.getByRole("searchbox", { name: "Search tracking groups and metrics" });
  const result = sidebar.getByRole("link", { name: "Reports", exact: true });
  await expect(result).toHaveCount(0);
  await search.fill("  rEpOrTs ");
  await expect(result).toBeVisible();
  await expect(sidebar.getByText("No matching groups or metrics")).toHaveCount(0);
  await result.click();
  await expect(page).toHaveURL(/\/data#reports$/);
  await expect(page.getByRole("heading", { name: "Data Management", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeInViewport();
  await expect(reportDate).toHaveValue(displayDate(today()));
});

async function exportCsv(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export report", exact: true }).click();
  return readFile((await (await download).path())!, "utf8");
}

test("reports configure inside Settings and stay within the viewport in both themes", async ({ page }, info) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const sidebar = page.locator("#workspace-sidebar");
  await sidebar.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(sidebar.getByRole("link", { name: /^(My Sites|Data Management)$/ })).toHaveText(["My Sites", "Data Management"]);
  await expect(sidebar.getByRole("link", { name: "Reports", exact: true })).toHaveCount(0);
  await sidebar.getByRole("link", { name: "Data Management", exact: true }).click();
  await expect(page).toHaveURL(/\/data$/);
  await expect(page.locator(".desktop-breadcrumb:not(svg)")).toHaveText(["Workspace", "Data Management"]);
  await expect(page.getByRole("button", { name: "Export All Data" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import Data" })).toBeVisible();

  const preview = page.getByRole("region", { name: "Report preview" });
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate(value => localStorage.setItem("constat.appearance.v1", value), theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await reportSelector(page).selectOption("work-log");
      await page.getByRole("combobox", { name: "Work item" }).selectOption("demo-earth-work");
      await expect(preview).toContainText(/\d+\.?\d* m³/);
      await expect(preview).toContainText("Residential Tower");
      const searchFits = await page.getByRole("textbox", { name: "Search report records" }).evaluate(input => {
        const box = input.closest(".search-input")!;
        return box.getBoundingClientRect().right <= box.parentElement!.getBoundingClientRect().right + 0.5;
      });
      expect(searchFits, `Search should fit its column at ${width}px in ${theme} mode`).toBe(true);
      const range = page.getByRole("button", { name: /Report date range/ });
      await range.click();
      await page.getByRole("menuitem", { name: "7 days", exact: true }).click();
      await expect(preview).toContainText("7 days");
      await range.click();
      await page.getByRole("menuitem", { name: "Custom", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Custom date range" });
      await dialog.getByLabel("From", { exact: true }).fill(shiftDay(today(), -2));
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(range).toHaveAccessibleName(/7 days/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await expect(page.getByRole("button", { name: "Export report", exact: true })).toBeEnabled();
      if (width !== 320) await page.screenshot({ path: info.outputPath(`data-management-${width}-${theme}.png`) });
      await reportSelector(page).selectOption("employees");
      await expect(page.getByRole("button", { name: /Report date range/ })).toHaveCount(0);
      await expect(preview).toContainText("Current roster");
      await page.getByRole("combobox", { name: "Category" }).selectOption("non-technical");
      await expect(preview).toContainText("Non-technical");
    }
  }
});

test("machine and custom reports preserve saved values, entity filters and units", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(day => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const machine = db.machines[0];
    machine.type = "Tracked backhoe";
    db.defaultTrackingEntries.push({
      id: "qa-untyped-machine", projectId: machine.projectId, date: day, metricId: "machinery",
      createdAt: machine.createdAt, updatedAt: machine.updatedAt,
      definition: {
        id: "machinery", group: "Machinery", name: "Machinery", description: "Earlier machine records",
        parameters: ["name", "status"].map(id => ({ id, name: id === "name" ? "Machine name" : "Status",
          dataType: "text", unit: "", required: true, showOnDashboard: false })),
      },
      values: { name: "Tractor without classification", status: "Active" },
    });
    const source = db.customTrackingDefinitions.find(row => row.id === "demo-earth-work")!;
    const parameter = { id: "depth", name: "Depth", dataType: "number" as const, unit: "cm", required: true, showOnDashboard: true };
    const tracker = { ...source, id: "qa-report-depth", name: "Pier depth QA", parameters: [parameter] };
    db.customTrackingDefinitions.push(tracker);
    const workspace = db.trackingWorkspaces.find(row => row.projectId === machine.projectId)!;
    workspace.customItems.push({ definitionId: tracker.id, group: "Daily Work" });
    db.customTrackingEntries.push({
      ...db.customTrackingEntries[0], id: "qa-report-depth-entry", definitionId: tracker.id,
      definition: tracker, date: day, values: { depth: "3.25" },
    });
    localStorage.setItem(key, JSON.stringify(db));
  }, today());

  await page.goto("/machinery");
  const table = page.locator(".machinery-records-table table");
  const untyped = table.getByRole("row").filter({ hasText: "Tractor without classification" });
  await expect(untyped.getByRole("cell").nth(2)).toHaveText("—");
  await untyped.getByRole("button", { name: "View Tractor without classification" }).press("Enter");
  await expect(page.getByRole("dialog", { name: "Tractor without classification" })).toBeVisible();
  await page.goto("/data");
  await reportSelector(page).selectOption("machinery");
  const search = page.getByRole("textbox", { name: "Search report records" });
  await search.fill("Tracked backhoe");
  const preview = page.getByRole("region", { name: "Report preview" });
  await expect(preview.locator("dd").last()).toHaveText("1");
  const csv = await exportCsv(page);
  expect(csv).toContain('"Sl. No.","Machine","Machine type","Identification","Meter unit","Status"');
  expect(csv).toContain('"Excavator 01","Tracked backhoe"');
  expect(csv).not.toContain("Tractor without classification");
  await search.fill("Tractor without classification");
  expect(await exportCsv(page)).toContain('"Tractor without classification","—"');

  await reportSelector(page).selectOption("diesel");
  const machine = page.getByRole("combobox", { name: "Machine", exact: true });
  await machine.selectOption("machine-1");
  await expect(preview).toContainText("Excavator 01");
  const diesel = await exportCsv(page);
  expect(diesel).toContain('"Excavator 01"');
  expect(diesel).not.toContain('"Concrete Mixer 01"');

  await reportSelector(page).selectOption("custom:qa-report-depth");
  await expect(preview).toContainText("3.25 cm");
  const custom = await exportCsv(page);
  expect(custom).toContain('"Date","Depth (cm)"');
  expect(custom).toContain('"3.25"');
});
