import { login, setReportingPreset } from "./helpers";
import { checkRegisterStock } from "./material-stock-checks";
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { AuthDatabase } from "../../src/lib/auth-models";
import type { Database } from "../../src/lib/models";
import { displayDate, shiftDay, today } from "../../src/lib/format";

const cementCatalog = JSON.parse(readFileSync("src/lib/default-tracking-catalog.json", "utf8")).cement;

async function demo(page: import("@playwright/test").Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("built-in material stock matches Inventory while the date filter changes only transactions", async ({ page }, info) => {
  await demo(page);
  await page.goto("/inventory");
  const inventory = page.locator("main tbody tr");
  await expect(inventory).toHaveCount(4);
  const balances = await inventory.evaluateAll(rows => rows.map(row =>
    Array.from(row.querySelectorAll("td"), cell => cell.innerText.trim())));
  const stock = page.getByRole("region", { name: "Available stock", exact: true });
  const transactions = page.locator(".material-record-table tbody tr");
  for (const [material, received, consumed, available, unit] of balances) {
    await page.goto(`/${material.toLowerCase().replaceAll(" ", "-")}?period=All+time`);
    await expect(page.getByRole("heading", { level: 1, name: material, exact: true })).toBeVisible();
    await expect(transactions).toHaveCount(2);
    const summary = [available, received, consumed].map(value => `${value} ${unit}`);
    await expect(stock).toContainText("All recorded dates");
    await expect(stock.locator("dd")).toHaveText(summary);
    if (material === "Steel" || material === "Coarse Aggregate") {
      await checkRegisterStock(page, info, [material, received, consumed, available, unit]);
    }
    await setReportingPreset(page, "Today");
    await expect(transactions).toHaveCount(1);
    await expect(transactions).toContainText("Consumed");
    await expect(stock.locator("dd")).toHaveText(summary);
  }
});

test("built-in material stock follows the register view grant", async ({ page }) => {
  await login(page, "siteemployee");
  await page.evaluate(() => {
    const key = "constat.accounts.v1";
    const accounts: AuthDatabase = JSON.parse(localStorage.getItem(key)!);
    const member = accounts.memberships.find(row => row.userId === "user-demo-employee")!;
    member.trackingViewMetricIds = ["steel"];
    member.trackingMetricIds = [];
    localStorage.setItem(key, JSON.stringify(accounts));
  });
  const stock = page.getByRole("region", { name: "Available stock" });
  await page.goto("/steel");
  await expect(stock.locator("dd")).toHaveText(["25 tonnes", "42 tonnes", "17 tonnes"]);
  await expect(page.getByRole("button", { name: "Add Steel Entry" })).toHaveCount(0);
  await page.goto("/cement");
  await expect(page.getByText("Tracking metric unavailable")).toBeVisible();
  await expect(stock).toHaveCount(0);
});

test("Material Log scopes its rows, detail links and picker to separate view and edit grants", async ({ page }) => {
  await login(page, "siteemployee");
  const hiddenId = await page.evaluate(() => {
    const key = "constat.accounts.v1";
    const accounts: AuthDatabase = JSON.parse(localStorage.getItem(key)!);
    const member = accounts.memberships.find(row => row.userId === "user-demo-employee")!;
    member.trackingViewMetricIds = ["steel", "cement"];
    member.trackingMetricIds = ["steel"];
    localStorage.setItem(key, JSON.stringify(accounts));
    const db: Database = JSON.parse(localStorage.getItem("constat.database.v1")!);
    return db.transactions.find(row => row.material === "Fine Aggregate")!.id;
  });
  await page.goto(`/materials?period=All+time&entry=${hiddenId}`);
  const dialog = page.getByRole("dialog");
  await expect(page.getByText("This record is unavailable.", { exact: false })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  const filter = page.getByRole("combobox", { name: "Filter material" });
  await expect(filter.locator("option")).toHaveText(["All materials", "Steel", "Cement"]);
  const rows = page.locator(".material-record-table tbody tr");
  await expect(rows).toHaveCount(4);
  await expect(rows.filter({ hasText: "Aggregate" })).toHaveCount(0);
  await rows.filter({ hasText: "Cement" }).first().getByRole("button", { name: /^View / }).click();
  await expect(dialog).toContainText("Cement");
  await expect(dialog.getByRole("button", { name: /Edit record|Delete record/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add Material Transaction" }).click();
  await expect(dialog.getByRole("combobox").locator("option")).toHaveText(["Choose a material", "Steel"]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.evaluate(() => {
    const key = "constat.accounts.v1";
    const accounts: AuthDatabase = JSON.parse(localStorage.getItem(key)!);
    accounts.memberships.find(row => row.userId === "user-demo-employee")!.trackingMetricIds = [];
    localStorage.setItem(key, JSON.stringify(accounts));
  });
  await page.reload();
  await expect(rows).toHaveCount(4);
  await expect(page.getByRole("button", { name: /Add Material Transaction|Add material/i })).toHaveCount(0);
});

test("material registers show both transaction types and number paginated results", async ({ page }) => {
  await demo(page);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const example = db.transactions.find(row => row.projectId === projectId)!;
    db.transactions = db.transactions.filter(row => row.projectId !== projectId);
    for (const material of ["Steel", "Cement", "Fine Aggregate", "Coarse Aggregate"] as const) {
      const count = material === "Steel" ? 18 : 2;
      for (let index = 0; index < count; index++) {
        db.transactions.push({ ...example, id: `qa-${material}-${index}`, material,
          type: index % 2 === 0 ? "Received" : "Consumed", quantity: index % 2 === 0 ? index + 30 : 1 });
      }
    }
    localStorage.setItem(key, JSON.stringify(db));
  });
  for (const path of ["/steel", "/cement", "/fine-aggregate", "/coarse-aggregate", "/materials"]) {
    await page.goto(`${path}?type=Consumed`);
    await setReportingPreset(page, "All time");
    const table = page.locator(".record-table-frame");
    const rows = table.locator("tbody tr");
    await expect(page.getByRole("combobox", { name: "Filter type" })).toHaveCount(0);
    await expect(rows.filter({ hasText: "Received" }).first()).toBeVisible();
    await expect(rows.filter({ hasText: "Consumed" }).first()).toBeVisible();
    if (path !== "/steel") continue;
    const footer = table.locator(":scope > .pagination");
    await expect(footer).toContainText("1–15 of 18 records");
    await footer.getByRole("button", { name: "Next page" }).click();
    await expect(rows.locator("[data-table-column=serial]")).toHaveText(["16", "17", "18"]);
    await expect(footer).toContainText("16–18 of 18 records");
    await page.getByRole("textbox", { name: "Search steel…" }).fill("Received");
    await expect(rows).toHaveCount(9);
    await expect(rows.first().locator("[data-table-column=serial]")).toHaveText("1");
    await expect(footer.locator(":scope > span")).toHaveText("9 records");
    await expect(footer.getByRole("button", { name: "Next page" })).toHaveCount(0);
  }
});

test("mobile tracking directories expose records and actions without clipping", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);

  for (const [path, heading] of [
    ["/machinery", "Machines"],
    ["/employees", "Employees"],
    ["/labour", "Daily labour count"],
    ["/fine-aggregate", "Fine Aggregate"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    const first = page.locator(".record-table-frame tbody tr").first();
    await expect(first).toBeVisible();
    await expect(first.getByRole("button", { name: /^View / })).toBeVisible();
    await expect(first.getByRole("button", { name: /^Actions for / })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }

  await page.goto("/non-technical-employees");
  await expect(page).toHaveURL(/\/employees\?category=non-technical$/);
  await expect(page.getByRole("region", { name: "Non-technical employees", exact: true })
    .getByRole("button", { name: "View Vijay Singh" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Technical employees", exact: true })).toContainText("This category is outside the selected filter.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("/fine-aggregate");

  await setReportingPreset(page, "All time");
  await expect(page.getByRole("button", { name: "Date range: All time" })).toBeVisible();
  const table = page.locator(".record-table-frame");
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByRole("combobox", { name: "Filter type" })).toHaveCount(0);
  await expect(table.getByRole("columnheader")).toHaveText(["Sl. No.", "Date", "Type", "Quantity", "Unit"]);
  const search = page.getByRole("textbox", { name: "Search fine aggregate…" });
  await search.fill("no-such-record");
  await expect(page.getByRole("heading", { name: "No matching records" })).toBeVisible();
  await search.fill("Received");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table.locator("td:nth-child(3)")).toHaveText("Received");
  await search.clear();
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(table.locator("td:nth-child(3)").filter({ hasText: "Consumed" })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await table.locator("tbody tr").first().getByRole("button", { name: /View fine aggregate entry/ }).press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Fine Aggregate");
  const actions = dialog.locator(".record-view-actions");
  await expect(actions.getByRole("button", { name: "Edit record" })).toBeVisible();
  await actions.getByRole("button", { name: "Delete record" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("permanently removes");
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await actions.getByRole("button", { name: "Close", exact: true }).click();
  await expect(table.locator("tbody tr")).toHaveCount(2);
});

test("Machine, Employee and Labour dialogs keep their actual inputs and validation", async ({ page }) => {
  await demo(page);
  await page.goto("/machinery");
  await page.getByRole("button", { name: "Add machine" }).first().click();
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Machine type *" })).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Notes" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save machine" }).click();
  await expect(dialog.getByRole("alert").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.goto("/employees");
  for (const action of ["Add technical employee", "Add non-technical employee"]) {
    await page.getByRole("button", { name: action, exact: true }).click();
    dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("textbox", { name: "Designation *" })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Notes" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close" }).click();
  }

  const date = shiftDay(today(), -10);
  await page.goto("/labour?period=All+time");
  await page.getByRole("button", { name: "Record labour count" }).first().click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Date", exact: true })).toBeVisible();
  await expect(dialog.getByLabel("Zone 1 labourers")).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Notes" })).toBeVisible();
  await dialog.getByRole("textbox", { name: "Date", exact: true }).fill(displayDate(date));
  await dialog.getByLabel("Zone 1 description").fill("Main crew");
  await dialog.getByLabel("Zone 1 labourers").fill("-1");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Enter a whole number from 0 to 100,000 for zone 1.");
  await dialog.getByLabel("Zone 1 labourers").fill("7");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog).toBeHidden();
  const saved = page.getByRole("row").filter({ hasText: displayDate(date) });
  await expect(saved.getByRole("cell", { name: "7", exact: true })).toBeVisible();
});

test("configured material history keeps units separate and hides receipt fields for Consumed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);
  await page.evaluate((catalog) => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const site = db.projects[0].id;
    let workspace = db.trackingWorkspaces.find((item: { projectId: string }) => item.projectId === site);
    if (!workspace) {
      workspace = { id: site, projectId: site, defaultsVersion: 2, hiddenItems: [], customItems: [], createdAt: "2026-10-31T06:00:00Z", updatedAt: "2026-10-31T06:00:00Z" };
      db.trackingWorkspaces.push(workspace);
    }
    const original = { id: "cement", name: "Cement", description: catalog.description, group: "Materials", parameters: catalog.parameters, version: 1 };
    const updated = { ...original, name: "Binder stock", version: 2, parameters: original.parameters.map((parameter: { id: string }) => parameter.id === "quantity" ? { ...parameter, unit: "kg" } : parameter) };
    workspace.defaultMetricOverrides = [...(workspace.defaultMetricOverrides ?? []).filter((item: { id: string }) => item.id !== "cement"), updated];
    for (const [id, definition, quantity] of [["fixture-bags", original, "20"], ["fixture-kg", updated, "10"]] as const) {
      db.defaultTrackingEntries.push({ id, projectId: site, metricId: "cement", definition,
        values: { type: "Received", quantity, date: "2026-10-31" }, date: "2026-10-31",
        createdAt: "2026-10-31T06:00:00Z", updatedAt: "2026-10-31T06:00:00Z" });
    }
    localStorage.setItem(key, JSON.stringify(db));
  }, cementCatalog);
  await page.reload();
  await page.goto("/cement");
  await expect(page.locator(".register-stock-summary")).toHaveCount(1);
  const stock = page.getByRole("region", { name: "Available stock" });
  await expect(stock.getByText("All recorded dates")).toHaveCount(1);
  await expect(stock.locator("dl")).toHaveCount(2);
  await expect(stock.locator("dl").filter({ hasText: "bags" }).locator("dd")).toHaveText(["590 bags", "1,020 bags", "430 bags"]);
  await expect(stock.locator("dl").filter({ hasText: "kg" }).locator("dd")).toHaveText(["10 kg", "10 kg", "0 kg"]);
  await expect(page.getByRole("button", { name: /^Date range:/ })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Configuration" })).toHaveCount(0);
  await expect(page.locator(".record-table-frame").first()).not.toContainText(/Version \d+/);
  await expect(page.getByText(/Configuration version/)).toHaveCount(0);
  await page.getByRole("button", { name: "Add entry" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).not.toContainText(/Version \d+/);
  await dialog.getByRole("combobox", { name: "Transaction type *" }).selectOption({ label: "Consumed" });
  await expect(dialog.getByRole("textbox", { name: "Supplier" })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Vehicle number" })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Notes" })).toBeVisible();

  await page.goto("/materials?period=All+time&material=Cement");
  const rows = page.locator(".material-record-table tbody tr");
  await expect(rows).toHaveCount(4);
  await expect(rows.filter({ hasText: "Binder stock" })).toHaveCount(4);
  await expect(rows.filter({ hasText: "bags" })).toHaveCount(3);
  await expect(rows.filter({ hasText: "kg" })).toHaveCount(1);
  await rows.filter({ hasText: "Consumed" }).getByRole("button").click();
  await expect(dialog.locator(".material-record-quantity")).toContainText("bags");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await rows.filter({ hasText: "kg" }).getByRole("button").click();
  await expect(dialog.locator(".material-record-quantity")).toContainText(/10\s*kg/);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add Material Transaction" }).click();
  await dialog.getByRole("combobox", { name: /^Material/ }).selectOption({ label: "Binder stock" });
  await expect(dialog.getByLabel("Quantity (kg)")).toBeVisible();
});

test("material forms retain Received and Consumed fields with compact desktop rows", async ({ page }) => {
  await demo(page);
  await page.goto("/fine-aggregate");
  await page.getByRole("button", { name: "Add Fine Aggregate Entry" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Supplier" })).toBeVisible();
  await expect(dialog).toContainText("Available: 45 m³");
  await expect(dialog.getByRole("textbox", { name: "Notes (optional)" })).toBeVisible();
  const top = await dialog.locator(".entry-field-date, .entry-field-type, .entry-field-quantity").evaluateAll(fields =>
    fields.map(field => Math.round(field.getBoundingClientRect().top)));
  expect(top).toHaveLength(3);
  expect(new Set(top).size).toBe(1);
  const receipt = await dialog.locator(".entry-field-supplier, .entry-field-reference").evaluateAll(fields =>
    fields.map(field => Math.round(field.getBoundingClientRect().top)));
  expect(receipt).toEqual([receipt[0], receipt[0]]);
  expect(receipt[0]).toBeGreaterThan(top[0]);

  await dialog.getByRole("combobox", { name: "Transaction type *" }).selectOption({ label: "Consumed" });
  await expect(dialog.getByRole("textbox", { name: "Supplier" })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Invoice / challan / reference" })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Vehicle number" })).toHaveCount(0);
  const consumed = await dialog.locator(".entry-field-date, .entry-field-type, .entry-field-quantity").evaluateAll(fields =>
    fields.map(field => Math.round(field.getBoundingClientRect().top)));
  expect(consumed).toHaveLength(3);
  expect(new Set(consumed).size).toBe(1);
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
});

test("metric links have no selection arrow while group chevrons remain", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);
  await page.goto("/fine-aggregate");
  await page.getByRole("button", { name: "Open navigation" }).click();
  const active = page.locator('.sidebar .nav-link[aria-current="page"]');
  await expect(active).toContainText("Fine Aggregate");
  await expect(active.locator("svg")).toHaveCount(1);
  await expect(page.locator(".sidebar .nav-group-chevron svg").first()).toBeVisible();
  await expect(page.locator(".sidebar .site-settings .nav-group-toggle > svg")).toHaveCount(1);
});

test("a record page opens with its header and site context after scrolled navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Expand Workforce" }).click();
  await page.getByRole("link", { name: "Daily labour count" }).click();
  await expect(page).toHaveURL(/\/labour$/);
  await expect.poll(() => page.evaluate(() => {
    const heading = document.querySelector("h1")?.getBoundingClientRect();
    const company = document.querySelector(".project-bar strong")?.getBoundingClientRect();
    return window.scrollY === 0 && !!heading && !!company && heading.top >= 0 && company.top >= 0;
  })).toBe(true);
});
