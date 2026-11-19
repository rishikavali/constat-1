import { expect, test } from "@playwright/test";

async function openDemo(page: import("@playwright/test").Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function addDailyWorkFixture(page: import("@playwright/test").Page) {
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const stamp = "2026-10-31T06:00:00.000Z";
    const definition = {
      id: "fixture-daily-work-metric", projectId, name: "Test activity",
      description: "Isolated presentation fixture", dataType: "text", unit: "",
      showOnDashboard: false, status: "Active", version: 2,
      parameters: [{ id: "quantity", name: "Quantity", dataType: "number", unit: "m³", required: true, showOnDashboard: false }],
      createdAt: stamp, updatedAt: stamp,
    };
    db.customTrackingDefinitions.push(definition);
    db.customTrackingEntries.push({
      id: "fixture-daily-work-entry", projectId, definitionId: definition.id,
      definition: { ...definition, version: 1 }, date: "2026-10-31",
      value: "", values: { quantity: "0" }, createdAt: stamp, updatedAt: stamp,
    });
    let workspace = db.trackingWorkspaces.find((item: { projectId: string }) => item.projectId === projectId);
    if (!workspace) {
      workspace = { id: projectId, projectId, defaultsVersion: 2, hiddenItems: [], customItems: [], createdAt: stamp, updatedAt: stamp };
      db.trackingWorkspaces.push(workspace);
    }
    workspace.customItems.push({ definitionId: definition.id, group: "Daily Work" });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.reload();
}

test("Actions headings share the button-group axis across record and Settings tables", async ({ page }) => {
  await openDemo(page);
  await addDailyWorkFixture(page);
  for (const path of [
    "/work",
    "/custom-tracking/fixture-daily-work-metric",
    "/my-sites",
    "/users",
  ]) {
    await page.goto(path);
    if (path === "/custom-tracking/fixture-daily-work-metric") await page.getByRole("combobox", { name: "Date range" }).selectOption("All time");
    if (path === "/users") await page.getByRole("tab", { name: "Employees", exact: false }).click();
    const table = page.locator('table:has(th:text-is("Actions"))').first();
    await expect(table.locator("tbody tr").first()).toBeVisible();
    const alignment = await table.evaluate((element) => {
      const heading = [...element.querySelectorAll("th")].find((item) => item.textContent?.trim() === "Actions")!;
      const column = [...heading.parentElement!.children].indexOf(heading);
      const cell = [...element.querySelectorAll("tbody tr")]
        .map((row) => row.children.item(column))
        .find((item): item is Element => !!item?.querySelector("button"))!;
      const buttons = [...cell.querySelectorAll("button")]
        .map((button) => button.getBoundingClientRect())
        .filter((rect) => rect.width && rect.height);
      const textRange = document.createRange();
      textRange.selectNodeContents(heading);
      const text = textRange.getBoundingClientRect();
      const buttonCenter = (Math.min(...buttons.map((rect) => rect.left)) +
        Math.max(...buttons.map((rect) => rect.right))) / 2;
      return {
        delta: Math.abs((text.left + text.right) / 2 - buttonCenter),
        headingPadding: getComputedStyle(heading).paddingLeft,
        cellPadding: getComputedStyle(cell).paddingLeft,
      };
    });
    expect(alignment.delta, path).toBeLessThan(2);
    expect(alignment.headingPadding, path).toBe(alignment.cellPadding);
  }

  await page.goto("/machinery");
  await page.getByRole("button", { name: "View Excavator 01" }).click();
  await expect(page.getByRole("dialog", { name: "Record details" }).getByRole("button", { name: "Edit machine" })).toBeVisible();
  await page.getByRole("dialog", { name: "Record details" }).getByRole("button", { name: "Close" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/machinery");
  await page.getByRole("button", { name: "View Excavator 01" }).click();
  await expect(page.getByRole("dialog", { name: "Record details" }).getByRole("button", { name: "Delete machine" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("custom metric records hide configuration versions while keeping date guidance", async ({ page }) => {
  await openDemo(page);
  await addDailyWorkFixture(page);
  await page.goto("/custom-tracking/fixture-daily-work-metric");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("All time");
  await expect(page.getByRole("heading", { name: "Recorded values" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Configuration" })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Actions" })).toBeVisible();
  await expect(page.locator("table")).not.toContainText(/Version \d+/);

  await page.getByRole("button", { name: "Add record" }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("The record date determines its dashboard period.");
  await expect(dialog).not.toContainText(/Version \d+/);
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: /Actions for Test activity/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("This record keeps its original fields and units.");
  await expect(dialog).not.toContainText(/Version \d+/);
});
