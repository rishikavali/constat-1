import { expect, test } from "@playwright/test";
import { setReportingPreset, reportingDateTrigger } from "./helpers";

test("configured columns, historical units, View, Edit and shared period stay usable at 390px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const stamp = "2026-10-31T06:00:00.000Z";
    const fields = [
      { id: "moisture", name: "Moisture", dataType: "number", unit: "%", required: true, showOnDashboard: false },
      { id: "batches", name: "Batches", dataType: "number", unit: "batches", required: false, showOnDashboard: false },
      { id: "approved", name: "Approved", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
      { id: "note", name: "Note", dataType: "text", unit: "", required: false, showOnDashboard: false },
    ];
    const definition = { id: "fixture-record-polish", projectId, name: "Moisture reading", description: "", dataType: "text", unit: "", showOnDashboard: false, status: "Active", version: 2, parameters: fields, createdAt: stamp, updatedAt: stamp };
    const old = { ...definition, version: 1, parameters: [{ ...fields[0], unit: "kg" }, fields[1], fields[2], fields[3]] };
    db.customTrackingDefinitions.push(definition);
    for (const [id, snapshot, values] of [
      ["fixture-current", definition, { moisture: "0", batches: "3", approved: "No", note: "A long note that should wrap within its own table cell without widening the page" }],
      ["fixture-old", old, { moisture: "12", batches: "2", approved: "Yes", note: "Older reading" }],
    ] as const) db.customTrackingEntries.push({ id, projectId, definitionId: definition.id, definition: snapshot, date: "2026-10-31", value: "", values, createdAt: stamp, updatedAt: stamp });
    let workspace = db.trackingWorkspaces.find((item: { projectId: string }) => item.projectId === projectId);
    if (!workspace) {
      workspace = { id: projectId, projectId, defaultsVersion: 2, hiddenItems: [], customItems: [], createdAt: stamp, updatedAt: stamp };
      db.trackingWorkspaces.push(workspace);
    }
    workspace.customItems.push({ definitionId: definition.id, group: "Materials" });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/custom-tracking/fixture-record-polish");
  await setReportingPreset(page, "All time");
  await expect(page.getByRole("columnheader", { name: "Moisture (%)" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Moisture (kg)" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Batches" })).toBeVisible();
  const rows = page.locator(".custom-record-table tbody tr");
  await expect(rows.first()).toContainText("0");
  await expect(rows.first()).toContainText("No");
  await expect(rows.last()).toContainText("12");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await rows.first().getByRole("button", { name: /^View / }).click();
  const details = page.getByRole("dialog");
  await expect(details).toContainText("Moisture (%)");
  await expect(details).toContainText("Batches");
  await expect(details).not.toContainText("Batches (batches)");
  await expect(details).toContainText("No");
  await details.getByRole("button", { name: "Close" }).first().click();
  await rows.last().getByRole("button", { name: /^View / }).click();
  await expect(page.getByRole("dialog")).toContainText("Moisture (kg)");
  await expect(page.getByRole("dialog")).not.toContainText("Moisture (%)");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await rows.first().getByRole("button", { name: /^View / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit record" }).click();
  await expect(page.getByRole("dialog", { name: /^Edit Moisture reading record/ })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await setReportingPreset(page, "Today");
  await expect(page.getByRole("heading", { name: "No records in this period" })).toBeVisible();
  await setReportingPreset(page, "All time");
  await expect(rows).toHaveCount(2);
  const sheet = await setReportingPreset(page, "Custom");
  await expect(sheet!.getByLabel("From", { exact: true })).toBeVisible();
  await expect(sheet!.getByLabel("To", { exact: true })).toBeVisible();
  await sheet!.getByRole("button", { name: "Close" }).click();
  await setReportingPreset(page, "30 days");
  await expect(page.getByRole("button", { name: /^Date range:/ })).toContainText("30 days");
});

test("earlier Daily Work records use compact actions and date selection", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const stamp = new Date().toISOString();
    db.workLogs.push({ id: "qa-earlier-work", projectId, createdAt: stamp, updatedAt: stamp,
      date: stamp.slice(0, 10), activityId: "activity-earthwork", location: "QA test area",
      quantity: 25, unit: "m³", description: "QA historical excavation", status: "Ongoing", notes: "" });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/work-log");
  await page.getByRole("link", { name: "Earlier Daily Work records" }).click();
  const period = reportingDateTrigger(page);
  await expect(period).toBeVisible();
  await setReportingPreset(page, "All time");
  await expect(page.getByRole("combobox", { name: "Filter Activity type" })).toContainText("All activity types");
  await expect(page.getByRole("combobox", { name: "Filter Status" })).toContainText("All statuses");
  const row = page.locator(".daily-work-record-table tbody tr").first();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /^View / }).click();
  const details = page.getByRole("dialog", { name: /^Work Entry ·/ });
  await expect(details).toContainText("Quantity");
  await expect(details.getByRole("button", { name: "Edit record" })).toBeVisible();
  await expect(details.getByRole("button", { name: "Delete record" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
});

test("a long custom Add form can scroll to Save and Cancel with a keyboard-sized viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const stamp = "2026-10-31T06:00:00.000Z";
    db.customTrackingDefinitions.push({
      id: "fixture-long-form", projectId, name: "Long inspection", description: "",
      dataType: "text", unit: "", showOnDashboard: false, status: "Active",
      parameters: Array.from({ length: 20 }, (_, index) => ({ id: `field-${index + 1}`, name: `Field ${index + 1}`, dataType: "text", unit: "", required: false, showOnDashboard: false })),
      createdAt: stamp, updatedAt: stamp,
    });
    let workspace = db.trackingWorkspaces.find((item: { projectId: string }) => item.projectId === projectId);
    if (!workspace) {
      workspace = { id: projectId, projectId, defaultsVersion: 2, hiddenItems: [], customItems: [], createdAt: stamp, updatedAt: stamp };
      db.trackingWorkspaces.push(workspace);
    }
    workspace.customItems.push({ definitionId: "fixture-long-form", group: "Site Operations" });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/custom-tracking/fixture-long-form");
  await page.getByRole("button", { name: "Add record" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Field 20" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 500 });
  await dialog.getByRole("textbox", { name: "Field 20" }).click();
  await dialog.getByRole("button", { name: "Save record" }).scrollIntoViewIfNeeded();
  const geometry = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]')!;
    const save = [...dialog.querySelectorAll("button")].find((button) => button.textContent?.includes("Save record"))!;
    const cancel = [...dialog.querySelectorAll("button")].find((button) => button.textContent?.includes("Cancel"))!;
    return { saveBottom: save.getBoundingClientRect().bottom, cancelBottom: cancel.getBoundingClientRect().bottom, width: document.documentElement.scrollWidth - innerWidth };
  });
  expect(geometry.saveBottom).toBeLessThanOrEqual(500);
  expect(geometry.cancelBottom).toBeLessThanOrEqual(500);
  expect(geometry.width).toBe(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});
