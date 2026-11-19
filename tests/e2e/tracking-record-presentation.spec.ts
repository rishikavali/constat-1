import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

const cementCatalog = JSON.parse(readFileSync("src/lib/default-tracking-catalog.json", "utf8")).cement;

async function demo(page: import("@playwright/test").Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("mobile tracking directories expose records and actions without clipping", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);

  for (const [path, heading] of [
    ["/machinery", "Machines"],
    ["/employees", "Technical Employees"],
    ["/labour", "Labour Count / Day"],
    ["/fine-aggregate", "Fine Aggregate"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.locator(".compact-record-cards .compact-record-card").first()).toBeVisible();
    if (path === "/machinery") await expect(page.locator(".compact-record-card").first().getByRole("button", { name: /^View / })).toBeVisible();
    else await expect(page.locator(".compact-record-card .compact-record-view").first()).toBeVisible();
    if (path !== "/machinery") await expect(page.locator(".compact-record-card .compact-record-more").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }

  await page.goto("/non-technical-employees");
  await expect(page.getByRole("heading", { name: "No entries yet." })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("/fine-aggregate");

  await page.getByRole("button", { name: /^Date range:/ }).click();
  await page.getByRole("dialog", { name: "Date range" }).getByRole("radio", { name: "All time" }).check();
  await page.getByRole("dialog", { name: "Date range" }).getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("button", { name: "Date range: All time" })).toBeVisible();
  await expect(page.locator(".compact-record-card")).toHaveCount(2);
  await page.getByRole("textbox", { name: "Search fine aggregate…" }).fill("no-such-record");
  await expect(page.getByRole("heading", { name: "No matching records" })).toBeVisible();
  await page.getByRole("textbox", { name: "Search fine aggregate…" }).fill("");
  await page.getByRole("combobox", { name: "Filter type" }).selectOption({ label: "Received" });
  await expect(page.locator(".compact-record-card")).toHaveCount(1);
  await page.getByRole("combobox", { name: "Filter type" }).selectOption({ label: "All transactions" });
  await page.locator(".compact-record-card-heading strong").first().evaluate((title) => {
    title.textContent = "Fine Aggregate with a very long custom display name that must wrap inside the mobile record card";
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: /View fine aggregate entry/ }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Fine Aggregate");
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: /Actions for fine aggregate entry/ }).first().click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(page.getByRole("dialog")).toContainText("Edit Fine Aggregate Entry");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).pointerEvents)).toBe("auto");
  await page.getByRole("button", { name: /Actions for fine aggregate entry/ }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("permanently removed");
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("Machine, Employee and Labour dialogs keep their actual inputs and validation", async ({ page }) => {
  await demo(page);
  await page.goto("/machinery");
  await page.getByRole("button", { name: "Add machine" }).first().click();
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Machine type *" })).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Notes" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog.getByRole("alert").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();

  for (const path of ["/employees", "/non-technical-employees"]) {
    await page.goto(path);
    await page.getByRole("button", { name: "Add Employee" }).first().click();
    dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("textbox", { name: "Designation *" })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Notes" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close" }).click();
  }

  await page.goto("/labour");
  await page.getByRole("button", { name: "Add Labour Count / Day" }).first().click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Date *" })).toBeVisible();
  await expect(dialog.getByRole("spinbutton", { name: "Labourers present *" })).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Notes" })).toBeVisible();
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog.getByRole("alert").first()).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "Stock by recorded unit" })).toBeVisible();
  await expect(page.getByText(/bags available/)).toBeVisible();
  await expect(page.getByText("10 kg available", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Date range:/ })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Configuration" })).toHaveCount(0);
  await expect(page.locator(".compact-record-cards").first()).not.toContainText(/Version \d+/);
  await expect(page.getByText(/Configuration version/)).toHaveCount(0);
  await page.getByRole("button", { name: "Add entry" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).not.toContainText(/Version \d+/);
  await dialog.getByRole("combobox", { name: "Transaction type *" }).selectOption({ label: "Consumed" });
  await expect(dialog.getByRole("textbox", { name: "Supplier" })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Vehicle number" })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Notes" })).toBeVisible();
});

test("material forms retain Received and Consumed fields with compact desktop rows", async ({ page }) => {
  await demo(page);
  await page.goto("/fine-aggregate");
  await page.getByRole("button", { name: "Add Fine Aggregate Entry" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Supplier" })).toBeVisible();
  await expect(dialog).toContainText("Available stock: 45 m³");
  const positions = await dialog.locator(".entry-field-type, .entry-field-quantity, .entry-field-date, .entry-field-supplier, .entry-field-reference, .entry-field-vehicle").evaluateAll((fields) => fields.map((field) => ({ top: field.getBoundingClientRect().top, width: field.getBoundingClientRect().width })));
  expect(positions).toHaveLength(6);
  expect(Math.abs(positions[0].top - positions[1].top)).toBeLessThan(2);
  expect(Math.abs(positions[2].top - positions[3].top)).toBeLessThan(2);
  expect(Math.abs(positions[4].top - positions[5].top)).toBeLessThan(2);

  await dialog.getByRole("combobox", { name: "Transaction type *" }).selectOption({ label: "Consumed" });
  await expect(dialog.getByRole("textbox", { name: "Supplier" })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Invoice / challan / reference" })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Vehicle number" })).toHaveCount(0);
  const width = await dialog.locator(".entry-field-date").evaluate((field) => ({ date: field.getBoundingClientRect().width, grid: field.parentElement!.getBoundingClientRect().width }));
  expect(width.date).toBeGreaterThan(width.grid * 0.9);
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
  await page.getByRole("link", { name: "Labour Count / Day" }).click();
  await expect(page).toHaveURL(/\/labour$/);
  await expect.poll(() => page.evaluate(() => {
    const heading = document.querySelector("h1")?.getBoundingClientRect();
    const company = document.querySelector(".project-bar strong")?.getBoundingClientRect();
    return window.scrollY === 0 && !!heading && !!company && heading.top >= 0 && company.top >= 0;
  })).toBe(true);
});
