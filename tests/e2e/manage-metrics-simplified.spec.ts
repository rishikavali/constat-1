import { setReportingPreset } from "./helpers";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function openResetPreview(page: Page) {
  await page.getByRole("button", { name: "Tracking setup actions" }).click();
  await page.getByRole("menuitem", { name: "Reset to defaults" }).click();
}

async function openFields(page: Page, name: string) {
  await page.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit fields" }).click();
}

test("Tracking setup exposes an open directory with record links and compact controls", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await expect(page.getByRole("heading", { name: "Tracking setup" })).toBeVisible();
  await expect(page.getByText(/^Choose what your team records at /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add group" })).toBeVisible();
  const actions = page.getByRole("button", { name: "Tracking setup actions" });
  await actions.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Reset to defaults" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(actions).toBeFocused();
  await page.getByRole("button", { name: "Add group" }).click();
  await expect(page.getByRole("dialog", { name: "Add tracking group" })).toBeVisible();
  await page.getByRole("dialog", { name: "Add tracking group" }).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: /Configure .* group/ })).toHaveCount(0);

  const search = page.getByRole("searchbox", { name: "Search trackers" });
  await search.fill("Diesel Log");
  await expect(page.locator(".tracking-workspace-groups").getByRole("heading", { name: "Machinery" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Diesel Log Activity" })).toBeVisible();
  await expect(page.locator(".tracking-workspace-groups").getByRole("heading", { name: "Workforce" })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search" }).click();
  await search.fill("Workforce");
  await expect(page.getByRole("link", { name: "Daily Attendance Activity" })).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await page.getByRole("combobox", { name: "Filter tracking groups" }).selectOption("Materials");
  await expect(page.locator(".tracking-directory-group")).toHaveCount(1);
  await search.fill("Daily Attendance");
  await expect(page.getByRole("button", { name: "Clear search and filters" })).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(page.locator(".tracking-directory-group")).toHaveCount(6);

  await openFields(page, "Daily Attendance");
  await expect(page.getByRole("dialog", { name: "Daily Attendance" })).toBeVisible();
  await page.getByRole("dialog", { name: "Daily Attendance" }).getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Actions for Machinery group" }).click();
  await page.getByRole("menuitem", { name: "Edit group" }).click();
  await expect(page.getByRole("dialog", { name: "Configure tracking group" }).getByLabel("Group name")).toHaveValue("Machinery");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Actions for Machinery group" }).press("Enter");
  await expect(page.getByRole("menuitem", { name: "Edit group" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".tracking-directory-items").getByText("Activity").first()).toBeVisible();
  await openFields(page, "Diesel Log");
  const dialog = page.getByRole("dialog", { name: "Diesel Log" });
  await expect(dialog.getByRole("heading", { name: /^Fields \(\d+\)$/ })).toBeVisible();
  await dialog.getByText("Tracker details").click();
  await expect(dialog.getByLabel("Metric name")).toHaveValue("Diesel Log");
  await dialog.getByText("Tracker details").click();
  await dialog.getByRole("button", { name: /Date.*Required/ }).click();
  await expect(dialog.getByLabel("Field name").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("combobox", { name: "Filter tracking groups" }).selectOption("Machinery");
  await page.getByRole("button", { name: "Add tracker to Machinery" }).click();
  const quick = page.getByRole("dialog", { name: "Add custom tracker" });
  await expect(quick).toContainText("Add a tracker to Machinery.");
  await expect(quick.getByLabel("What do you want to track?")).toHaveValue("activity");
  await expect(quick.getByRole("option", { name: "Record activity by date" })).toHaveCount(1);
  await expect(quick.getByRole("option", { name: "Keep a list" })).toHaveCount(1);
  await quick.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("combobox", { name: "Filter tracking groups" }).selectOption("");
  await expect(page.getByRole("button", { name: "Add work item" })).toHaveCount(0);

  const trackingBeforeCancel = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem("constat.database.v1")!);
    return db.trackingWorkspaces;
  });
  await openResetPreview(page);
  await expect(page.getByRole("alertdialog", { name: "Reset tracking metrics to defaults?" })).toBeVisible();
  await expect(page.getByRole("alertdialog").getByText("Remove Earth Work")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!).trackingWorkspaces)).toEqual(trackingBeforeCancel);
  await page.getByRole("button", { name: "Actions for Stores" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("records will be kept");
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove metric" }).click();
  await page.getByRole("button", { name: "Removed items (1)" }).click();
  await expect(page.getByRole("button", { name: "Restore Stores" })).toBeVisible();
  await page.getByRole("button", { name: "Restore Stores" }).click();
  await expect(page.getByRole("button", { name: "Removed items", exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Add group" })).toBeVisible();
  await expect(actions).toBeVisible();
  await expect(page.getByRole("button", { name: "Add tracker to Work Log" })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Add work item" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add tracker to Work Log" })).toBeVisible();
});

test("configured tracker names keep a separate role label and wrap at mobile width", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await openFields(page, "Machinery");
  const dialog = page.getByRole("dialog", { name: "Machinery" });
  await dialog.getByText("Tracker details").click();
  const renamed = "A long configured machinery register name that must wrap without covering its role";
  await dialog.getByLabel("Metric name").fill(renamed);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  const row = page.locator(".tracking-directory-item").filter({ hasText: renamed });
  await expect(row).toContainText(renamed);
  await expect(row.locator(".tracking-directory-role")).toHaveText("List");
  const geometry = await row.evaluate(element => ({
    nameHeight: element.querySelector(".tracking-directory-name")!.getBoundingClientRect().height,
    roleLeft: element.querySelector(".tracking-directory-role")!.getBoundingClientRect().left,
    nameRight: element.querySelector(".tracking-directory-name")!.getBoundingClientRect().right,
    pageWidth: document.documentElement.scrollWidth,
  }));
  expect(geometry.nameHeight).toBeGreaterThan(30);
  expect(geometry.nameRight).toBeLessThanOrEqual(geometry.roleLeft);
  expect(geometry.pageWidth).toBeLessThanOrEqual(390);
});

test("Reset to defaults adds deleted templates, restores removed defaults and leaves categories alone", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const site = db.projects[0].id;
    const settings = db.trackingWorkspaces.find((row: { projectId: string }) => row.projectId === site) ?? {
      id: site, projectId: site, defaultsVersion: 2, hiddenItems: [], customItems: [],
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    settings.hiddenItems = ["steel", "labour"];
    settings.deletedItems = ["steel"];
    db.trackingWorkspaces = [...db.trackingWorkspaces.filter((row: { projectId: string }) => row.projectId !== site), settings];
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/custom-tracking");
  await openResetPreview(page);
  await expect(page.getByRole("alertdialog").getByText("Add Steel")).toBeVisible();
  await expect(page.getByRole("alertdialog").getByText("Restore Labour Count / Day")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset to defaults" }).click();
  await expect(page.locator(".tracking-workspace-notice")).toContainText("default metric");
  await expect(page.getByRole("link", { name: "Steel Activity" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Labour Count / Day Activity" })).toBeVisible();
  const categories = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!).accountCategories);
  await openResetPreview(page);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText("This site already uses the default metrics")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!).accountCategories)).toEqual(categories);
});

test("Reset to defaults restores a metric removed through its action menu after refresh", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Actions for Site issues" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove metric" }).click();
  await expect(page.getByRole("button", { name: "Removed items (1)" })).toBeVisible();
  await openResetPreview(page);
  await expect(page.getByRole("alertdialog").getByText("Restore Site issues")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset to defaults" }).click();
  await expect(page.locator(".tracking-workspace-notice")).toContainText("default metric");
  await page.reload();
  await expect(page.getByRole("link", { name: "Site issues Activity" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Removed items (1)" })).toBeVisible();
  await openResetPreview(page);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText("This site already uses the default metrics")).toBeVisible();
});

test("Reset to defaults previews and removes empty and populated custom groups while retaining entries", async ({ page }, info) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const site = db.projects[0].id;
    const stamp = "2026-11-10T00:00:00.000Z";
    const settings = db.trackingWorkspaces.find((row: { projectId: string }) => row.projectId === site) ?? {
      id: site, projectId: site, defaultsVersion: 2, hiddenItems: [], customItems: [], createdAt: stamp, updatedAt: stamp,
    };
    settings.groups = [...(settings.groups ?? []),
      { id: "reset-empty-test", name: "Empty test group", description: "" },
      { id: "reset-populated-test", name: "Populated test group", description: "" }];
    settings.customItems = [...settings.customItems, { definitionId: "reset-test-metric", group: "reset-populated-test" }];
    settings.hiddenItems = [...new Set([...settings.hiddenItems, "steel"])];
    db.trackingWorkspaces = [...db.trackingWorkspaces.filter((row: { projectId: string }) => row.projectId !== site), settings];
    db.customTrackingDefinitions.push({ id: "reset-test-metric", projectId: site, name: "Test quantity", description: "",
      dataType: "number", unit: "m³", status: "Active", showOnDashboard: false, createdAt: stamp, updatedAt: stamp });
    db.customTrackingEntries.push({ id: "reset-test-entry", projectId: site, definitionId: "reset-test-metric",
      date: "2026-11-09", value: "3", createdAt: stamp, updatedAt: stamp });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/custom-tracking");
  await openResetPreview(page);
  const dialog = page.getByRole("alertdialog", { name: "Reset tracking metrics to defaults?" });
  await expect(dialog.getByText("Remove Empty test group")).toBeVisible();
  await expect(dialog.getByText("Remove Populated test group")).toBeVisible();
  await expect(dialog.getByText("Remove Test quantity")).toBeVisible();
  await expect(dialog.getByText("Restore Steel")).toBeVisible();
  await page.screenshot({ path: info.outputPath("tracking-reset-preview.png") });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Empty test group" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Populated test group" })).toBeVisible();
  await page.getByRole("button", { name: "Add tracker to Empty test group" }).click();
  await expect(page.getByRole("dialog", { name: "Add custom tracker" })).toContainText("Add a tracker to Empty test group.");
  await page.getByRole("dialog", { name: "Add custom tracker" }).getByRole("button", { name: "Cancel" }).click();
  await openResetPreview(page);
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset to defaults" }).click();
  await expect(page.getByRole("heading", { name: "Empty test group" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Populated test group" })).toHaveCount(0);
  await page.getByRole("button", { name: /Removed items/ }).click();
  await expect(page.getByRole("region", { name: "Removed Populated test group group" }).getByText("Test quantity")).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!));
  expect(saved.customTrackingEntries.some((row: { id: string; value: string }) => row.id === "reset-test-entry" && row.value === "3")).toBe(true);
  await openResetPreview(page);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText("This site already uses the default metrics")).toBeVisible();
});

test("Work Sheet adds Earthwork once and keeps its fields accessible", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-log");
  await page.getByRole("button", { name: "Add work item" }).click();
  const form = page.getByRole("dialog", { name: "Add work item" });
  await expect(form.getByLabel("Description of work")).toBeVisible();
  await expect(form.getByRole("combobox", { name: /^Unit/ })).toBeVisible();
  await expect(form.locator(".field")).toHaveCount(3);
  await form.getByLabel("Description of work").fill("Earthwork");
  await form.getByRole("combobox", { name: /^Unit/ }).selectOption("m³");
  await form.getByRole("button", { name: "Add work item" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator(".work-sheet-summary").getByRole("button", { name: "Earthwork" })).toHaveCount(1);
  await page.locator("aside.sidebar").getByRole("button", { name: "Expand Work Log" }).click();
  await expect(page.locator("aside.sidebar").getByRole("link", { name: "Earthwork" })).toHaveCount(0);
  await page.locator(".work-sheet-summary").getByRole("button", { name: "Earthwork" }).click();
  await expect(page.getByRole("dialog", { name: "Earthwork" })).toBeVisible();
  await page.getByRole("dialog", { name: "Earthwork" }).getByRole("button", { name: "Edit fields" }).click();
  await expect(page.getByRole("dialog", { name: "Earthwork", exact: true }).last()).toContainText("Fields");
  await page.getByRole("dialog", { name: "Earthwork", exact: true }).last().getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Add entry" }).first().click();
  const entry = page.getByRole("dialog", { name: "Add Earthwork entry" });
  await entry.getByLabel("Quantity executed (m³)").fill("3");
  await entry.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByText("3 m³").first()).toBeVisible();
  await page.goto("/work-log");
  await expect(page.locator(".work-sheet-summary").getByRole("row", { name: /Earthwork 3 m³/ })).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".work-sheet-summary").getByRole("row", { name: /Earthwork 3 m³/ })).toHaveCount(1);
});

test("existing Diesel Log keeps its configured fields and saved record details", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await openFields(page, "Diesel Log");
  const fields = page.getByRole("dialog", { name: "Diesel Log" });
  await fields.getByText("Tracker details").click();
  await expect(fields.getByLabel("Metric name")).toHaveValue("Diesel Log");
  await fields.getByRole("button", { name: /Date.*Required/ }).click();
  await expect(fields.getByLabel("Field name").first()).toHaveValue("Date");
  await fields.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("link", { name: "Diesel Log Activity" }).click();
  await setReportingPreset(page, "All time");
  await expect(page.locator(".diesel-record-table")).toContainText("Excavator 01");
  await page.getByRole("button", { name: /View diesel entry/ }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Total cost");
  await expect(page.getByRole("dialog")).toContainText(/meter reading/i);
});

test("Daily Attendance fields stay editable while older records remain readable", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const oldRecord = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem("constat.database.v1")!);
    return db.attendance.find((row: { notes: string }) => row.notes === "");
  });
  await page.goto("/custom-tracking");
  await openFields(page, "Daily Attendance");
  let form = page.getByRole("dialog", { name: "Daily Attendance" });
  await expect(form).toContainText("Workforce · Activity");
  await expect(form.locator(".metric-parameter-toggle")).toHaveCount(4);
  await expect(form.locator(".metric-parameter-toggle[aria-expanded=true]")).toHaveCount(0);
  await form.getByRole("button", { name: /Notes.*Text.*Optional/ }).click();
  await form.getByRole("checkbox", { name: "Required", exact: true }).check();
  await form.getByRole("button", { name: /Employee.*Text.*Required/ }).click();
  await expect(form.getByRole("button", { name: /Notes.*Text.*Required/ })).toBeVisible();
  await form.getByRole("button", { name: /Notes.*Text.*Required/ }).click();
  await expect(form.getByRole("checkbox", { name: "Required", exact: true })).toBeChecked();
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toHaveCount(0);
  await openFields(page, "Daily Attendance");
  form = page.getByRole("dialog", { name: "Daily Attendance" });
  await expect(form.getByRole("button", { name: /Notes.*Text.*Required/ })).toBeVisible();
  await form.getByRole("button", { name: /Notes.*Text.*Required/ }).click();
  await form.getByRole("checkbox", { name: "Required", exact: true }).uncheck();
  await form.getByRole("button", { name: "Cancel" }).click();
  await openFields(page, "Daily Attendance");
  form = page.getByRole("dialog", { name: "Daily Attendance" });
  await expect(form.getByRole("button", { name: /Notes.*Text.*Required/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await form.getByRole("button", { name: /Notes.*Text.*Required/ }).click();
  await form.getByRole("button", { name: "Add field" }).click();
  await page.getByRole("menu", { name: "Add field" }).getByRole("menuitem", { name: "Number" }).click();
  const newField = form.getByRole("button", { name: /New field 5.*Required/ });
  await expect(newField).toHaveAttribute("aria-expanded", "true");
  await expect(form.getByRole("textbox", { name: "Field name *" })).toBeFocused();
  await form.getByRole("button", { name: /Notes.*Text.*Required/ }).click();
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(newField).toHaveAttribute("aria-expanded", "true");
  await expect(form.getByRole("textbox", { name: "Field name *" })).toBeFocused();
  const actions = await form.getByRole("button", { name: "Save changes" }).evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, viewport: innerHeight, width: document.documentElement.scrollWidth };
  });
  expect(actions.top).toBeGreaterThanOrEqual(0);
  expect(actions.bottom).toBeLessThanOrEqual(actions.viewport);
  expect(actions.width).toBeLessThanOrEqual(390);
  await form.getByRole("button", { name: "Cancel" }).click();
  const historical = await page.evaluate((id: string) => {
    const db = JSON.parse(localStorage.getItem("constat.database.v1")!);
    return db.attendance.find((row: { id: string }) => row.id === id);
  }, oldRecord.id);
  expect(historical).toMatchObject({ id: oldRecord.id, date: oldRecord.date, status: oldRecord.status, notes: "" });
  expect(historical.trackingDefinition.parameters.find((field: { id: string }) => field.id === "notes").required).toBe(false);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/attendance");
  await page.getByText(/Original workflow and historical records/).click();
  await expect(page.locator(".attendance-days-table")).toBeVisible();
  await page.locator(".attendance-days-table").getByRole("button", { name: "View record" }).first().click();
  await expect(page.locator(".attendance-day-view")).toContainText(/Present|Absent/);
});

test("Machinery workflow notice stays readable above the mobile editor footer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await openFields(page, "Machinery");
  const dialog = page.getByRole("dialog", { name: "Machinery" });
  await expect(dialog.getByRole("heading", { name: "Fields (4)" })).toBeVisible();
  await dialog.getByRole("button", { name: /Machine type.*Required/ }).click();
  await dialog.getByRole("combobox", { name: "Type *" }).selectOption("number");
  const notice = dialog.locator(".metric-configuration-scroll > .info-note");
  await expect(notice).toContainText("Linked workflows use only records retaining their original required fields");
  await expect.poll(async () => notice.evaluate(element => {
    const footer = element.closest("form")?.querySelector(".form-actions");
    return !!footer && element.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top + 1;
  })).toBe(true);
  expect(await dialog.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(dialog.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
});

test("a custom tracker starts with a usable form and a chosen role", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Add tracker to Machinery" }).click();
  const quick = page.getByRole("dialog", { name: "Add custom tracker" });
  await expect(quick).toContainText("Add a tracker to Machinery.");
  await expect(quick.getByLabel("Tracking group")).toHaveCount(0);
  await quick.getByLabel("Tracker name").fill("Bridge piers");
  await quick.getByLabel("What do you want to track?").selectOption("register");
  await expect(quick).toContainText("Keep a list of things");
  await quick.getByRole("button", { name: "Add tracker" }).click();
  await expect(quick).toHaveCount(0);
  const row = page.locator(".tracking-directory-group").filter({ has: page.getByRole("heading", { name: "Machinery" }) }).locator(".tracking-directory-item").filter({ hasText: "Bridge piers" });
  await expect(row).toContainText("List");
  await openFields(page, "Bridge piers");
  const form = page.getByRole("dialog", { name: "Bridge piers" });
  await expect(form).toContainText("Machinery · List");
  await expect(form.locator(".metric-parameter-toggle[aria-expanded=true]")).toHaveCount(0);
  await form.getByRole("button", { name: /Name.*Text.*Required/ }).click();
  await form.getByRole("textbox", { name: "Field name *" }).fill("Pier code");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toHaveCount(0);
  await row.getByRole("link", { name: "Bridge piers List" }).click();
  await page.getByRole("button", { name: "Add record" }).first().click();
  const entry = page.getByRole("dialog", { name: "Add Bridge piers record" });
  await expect(entry.getByLabel("Pier code")).toBeVisible();
  await entry.getByLabel("Pier code").fill("P1");
  await entry.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator(".custom-record-table")).toContainText("P1");
});
