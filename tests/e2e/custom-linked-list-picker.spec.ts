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
    const fields = [{ id: "pier", name: "Select from Piers", dataType: "dropdown", unit: "",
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
  await page.getByRole("combobox", { name: "Date range" }).selectOption("All time");
  const existing = page.locator(".custom-record-table tbody tr").filter({ hasText: "3" });
  await expect(existing).toContainText("P1");
  await expect(existing).not.toContainText("Nov 2026 · 33333333");
  await existing.getByRole("button", { name: /^View / }).click();
  await expect(page.getByRole("dialog")).toContainText("P1");
  await expect(page.getByRole("dialog")).not.toContainText("33333333");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();

  await page.getByRole("button", { name: "Add record" }).first().click();
  const form = page.getByRole("dialog", { name: "Add Concrete Pour Log record" });
  const picker = form.getByRole("combobox", { name: "Select from Piers" });
  await picker.click();
  const choices = page.getByRole("listbox", { name: "Select from Piers" });
  await page.getByRole("combobox", { name: "Search select from piers" }).fill("P1");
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
});

test("Add tracker links an Activity to a same-group List without a separate field setup", async ({ page }) => {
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
  const source = form.getByRole("combobox", { name: "Link a list" });
  await expect(source.getByRole("option", { name: "Piers" })).toHaveCount(1);
  await source.selectOption({ label: "Piers" });
  await form.getByRole("button", { name: "Add tracker" }).click();
  await expect(form).toHaveCount(0);
  const linked = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem("constat.database.v1")!);
    const pier = db.customTrackingDefinitions.find((row: { name: string }) => row.name === "Piers");
    const pour = db.customTrackingDefinitions.find((row: { name: string }) => row.name === "Concrete Pour Log");
    return pour?.parameters.filter((field: { sourceMetricId?: string }) => field.sourceMetricId === `custom:${pier.id}`);
  });
  expect(linked).toHaveLength(1);
  expect(linked[0]).toMatchObject({ name: "Select from Piers", required: true });
});
