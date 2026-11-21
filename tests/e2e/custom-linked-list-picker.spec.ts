import { setReportingPreset } from "./helpers";
import { expect, test } from "@playwright/test";

test("linked list picks and reopens the item name without a date or ID", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const stamp = "2026-11-11T08:00:00.000Z";
    const registerId = "11111111-1111-4111-8111-111111111111";
    const logId = "22222222-2222-4222-8222-222222222222";
    const pierId = "33333333-3333-4333-8333-333333333333";
    const fields = [{ id: "pier", name: "Pier Number", dataType: "dropdown", unit: "",
      required: true, showOnDashboard: false, sourceMetricId: `custom:${registerId}`, choices: [] },
    { id: "quantity", name: "Quantity poured", dataType: "number", unit: "m³", required: true, showOnDashboard: false }];
    const register = { id: registerId, projectId, name: "Piers", description: "", dataType: "text", unit: "",
      status: "Active", metricRole: "register", showOnDashboard: false,
      parameters: [{ id: "name", name: "Name", dataType: "text", unit: "", required: true, showOnDashboard: false }],
      createdAt: stamp, updatedAt: stamp };
    const log = { id: logId, projectId, name: "Concrete Pour Log", description: "", dataType: "text", unit: "",
      status: "Active", metricRole: "activity", showOnDashboard: false, parameters: fields,
      createdAt: stamp, updatedAt: stamp };
    db.customTrackingDefinitions.push(register, log);
    db.customTrackingEntries.push({ id: pierId, projectId, definitionId: registerId, definition: register,
      date: "2026-11-10", value: "", values: { name: "P1" }, createdAt: stamp, updatedAt: stamp },
    { id: "44444444-4444-4444-8444-444444444444", projectId, definitionId: logId, definition: log,
      date: "2026-11-11", value: "", values: {
        pier: JSON.stringify({ kind: "record", sourceMetricId: `custom:${registerId}`, recordId: pierId,
          label: `P1 · 10 Nov 2026 · ${pierId.slice(0, 8)}` }), quantity: "3",
      }, createdAt: stamp, updatedAt: stamp });
    let workspace = db.trackingWorkspaces.find((item: { projectId: string }) => item.projectId === projectId);
    if (!workspace) {
      workspace = { id: projectId, projectId, defaultsVersion: 2, hiddenItems: [], customItems: [], createdAt: stamp, updatedAt: stamp };
      db.trackingWorkspaces.push(workspace);
    }
    workspace.customItems.push({ definitionId: registerId, group: "Materials" },
      { definitionId: logId, group: "Materials" });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/custom-tracking/22222222-2222-4222-8222-222222222222");
  await setReportingPreset(page, "All time");
  const existing = page.locator(".custom-record-table tbody tr").filter({ hasText: "3" });
  await expect(existing).toContainText("P1");
  await expect(existing).not.toContainText("Nov 2026 · 33333333");
  await existing.getByRole("button", { name: /^View / }).click();
  await expect(page.getByRole("dialog")).toContainText("P1");
  await expect(page.getByRole("dialog")).not.toContainText("33333333");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();

  await page.getByRole("button", { name: "Add record" }).first().click();
  const form = page.getByRole("dialog", { name: "Add Concrete Pour Log record" });
  const picker = form.getByRole("combobox", { name: "Pier Number" });
  await picker.click();
  const choices = page.getByRole("listbox", { name: "Pier Number" });
  await page.getByRole("combobox", { name: "Search pier number" }).fill("P1");
  await expect(choices.getByRole("option", { name: "P1", exact: true })).toBeVisible();
  await choices.getByRole("option", { name: "P1", exact: true }).click();
  await expect(picker).toContainText("P1");
  await form.getByRole("spinbutton", { name: /Quantity poured/ }).fill("12");
  await form.getByRole("button", { name: "Save record" }).click();
  await expect(form).toHaveCount(0);
  await page.reload();
  const saved = page.locator(".custom-record-table tbody tr").filter({ hasText: "12" });
  await expect(saved).toContainText("P1");
  await saved.getByRole("button", { name: /^View / }).click();
  await expect(page.getByRole("dialog")).toContainText("P1");
  await expect(page.getByRole("dialog")).not.toContainText("33333333");
  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Actions for Concrete Pour Log" }).click();
  await page.getByRole("menuitem", { name: "Edit fields" }).click();
  const editor = page.getByRole("dialog", { name: "Concrete Pour Log" });
  await expect(editor.getByRole("button", { name: /Pier Number.*From Piers.*Required/ })).toBeVisible();
  await expect(editor.getByRole("combobox", { name: "Link a list" })).toHaveCount(0);
  await editor.getByRole("button", { name: "Close" }).click();
  await page.goto("/users");
  await page.getByRole("tab", { name: "Employees" }).click();
  await page.getByRole("button", { name: "Tracking access" }).click();
  const access = page.getByRole("dialog", { name: "Tracking access" });
  await access.getByRole("button", { name: /Materials/ }).click();
  await access.getByRole("combobox", { name: "Piers access" }).selectOption("view");
  await access.getByRole("combobox", { name: "Concrete Pour Log access" }).selectOption("edit");
  await access.getByRole("button", { name: "Save tracking access" }).click();
  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout" }).click();
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Employee" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking/22222222-2222-4222-8222-222222222222");
  await expect(page).toHaveURL(/\/custom-tracking\/22222222-2222-4222-8222-222222222222$/);
  await page.getByRole("button", { name: "Add record" }).first().click();
  const employeeForm = page.getByRole("dialog", { name: "Add Concrete Pour Log record" });
  await employeeForm.getByRole("combobox", { name: "Pier Number" }).click();
  await page.getByRole("listbox", { name: "Pier Number" }).getByRole("option", { name: "P1" }).click();
  await employeeForm.getByRole("spinbutton", { name: /Quantity poured/ }).fill("4");
  await employeeForm.getByRole("button", { name: "Save record" }).click();
  await expect(employeeForm).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".custom-record-table tbody tr").filter({ hasText: "4" }).first()).toContainText("P1");
  await page.goto("/custom-tracking/11111111-1111-4111-8111-111111111111");
  await expect(page.getByRole("button", { name: "Add record" })).toHaveCount(0);
});

test("Add field links an Activity to a same-group List in two clicks", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Add tracker to Machinery" }).click();
  let form = page.getByRole("dialog", { name: "Add custom tracker" });
  await form.getByRole("textbox", { name: "Tracker name" }).fill("Piers");
  await form.getByRole("combobox", { name: "What do you want to track?" }).selectOption("register");
  await form.getByRole("button", { name: "Add tracker" }).click();
  await expect(form).toHaveCount(0);

  await page.getByRole("button", { name: "Add tracker to Machinery" }).click();
  form = page.getByRole("dialog", { name: "Add custom tracker" });
  await form.getByRole("textbox", { name: "Tracker name" }).fill("Concrete Pour Log");
  await form.getByRole("button", { name: "Add field" }).click();
  const menu = page.getByRole("menu", { name: "Add field" });
  await expect(menu).toContainText("Lists in Machinery");
  await menu.getByRole("menuitem", { name: "Piers" }).click();
  await expect(form.getByRole("textbox", { name: "Field name" }).last()).toHaveValue("Piers");
  await expect(form.getByRole("textbox", { name: "Field name" }).last()).toBeFocused();
  await form.getByRole("button", { name: "Add tracker" }).click();
  await expect(form).toHaveCount(0);
  const linked = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem("constat.database.v1")!);
    const pier = db.customTrackingDefinitions.find((row: { name: string }) => row.name === "Piers");
    const pour = db.customTrackingDefinitions.find((row: { name: string }) => row.name === "Concrete Pour Log");
    return pour?.parameters.filter((field: { sourceMetricId?: string }) => field.sourceMetricId === `custom:${pier.id}`);
  });
  expect(linked).toHaveLength(1);
  expect(linked[0]).toMatchObject({ name: "Piers", required: true });
  await page.getByRole("button", { name: "Actions for Concrete Pour Log" }).click();
  await page.getByRole("menuitem", { name: "Edit fields" }).click();
  const editor = page.getByRole("dialog", { name: "Concrete Pour Log" });
  await editor.getByRole("button", { name: /Piers.*From Piers.*Required/ }).click();
  await editor.getByRole("textbox", { name: "Field name" }).fill("Pier Number");
  await editor.getByRole("checkbox", { name: "Required", exact: true }).uncheck();
  await editor.getByRole("button", { name: "Add field" }).click();
  const editMenu = page.getByRole("menu", { name: "Add field" });
  await expect(editMenu.getByRole("menuitem", { name: "Piers" })).toHaveCount(0);
  await editMenu.getByRole("menuitem", { name: "Machinery" }).click();
  await expect(editor.getByRole("textbox", { name: "Field name" })).toHaveValue("Machinery");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toHaveCount(0);
  const sources = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem("constat.database.v1")!);
    return db.customTrackingDefinitions.find((row: { name: string }) => row.name === "Concrete Pour Log")
      ?.parameters.filter((field: { sourceMetricId?: string }) => !!field.sourceMetricId)
      .map((field: { sourceMetricId: string }) => field.sourceMetricId);
  });
  expect(sources).toContain("machinery");
  expect(sources).toHaveLength(2);
  const renamed = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem("constat.database.v1")!);
    const pier = db.customTrackingDefinitions.find((row: { name: string }) => row.name === "Piers");
    const pour = db.customTrackingDefinitions.find((row: { name: string }) => row.name === "Concrete Pour Log");
    return pour.parameters.find((field: { sourceMetricId?: string }) => field.sourceMetricId === `custom:${pier.id}`);
  });
  expect(renamed).toMatchObject({ id: linked[0].id, name: "Pier Number", required: false });
});
