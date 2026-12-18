import { setReportingPreset } from "./helpers";
import { expect, test } from "@playwright/test";
import { shiftDay, today } from "../../src/lib/format";

async function openDemo(page: import("@playwright/test").Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function addDailyWorkFixture(page: import("@playwright/test").Page) {
  await page.evaluate((day) => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const stamp = `${day}T06:00:00.000Z`;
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
      definition: { ...definition, version: 1 }, date: day,
      value: "", values: { quantity: "0" }, createdAt: stamp, updatedAt: stamp,
    });
    let workspace = db.trackingWorkspaces.find((item: { projectId: string }) => item.projectId === projectId);
    if (!workspace) {
      workspace = { id: projectId, projectId, defaultsVersion: 2, hiddenItems: [], customItems: [], createdAt: stamp, updatedAt: stamp };
      db.trackingWorkspaces.push(workspace);
    }
    workspace.customItems.push({ definitionId: definition.id, group: "Daily Work" });
    localStorage.setItem(key, JSON.stringify(db));
  }, today());
  await page.reload();
}

test("Actions headings share the button-group axis across record and Settings tables", async ({ page }) => {
  await openDemo(page);
  for (const path of [
    `/daily-machinery-usage?viewDate=${shiftDay(today(), -2)}`,
    "/my-sites",
    "/users",
  ]) {
    await page.goto(path);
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
  await expect(page.getByRole("dialog", { name: "Excavator 01" }).getByRole("button", { name: "Edit record" })).toBeVisible();
  await page.getByRole("dialog", { name: "Excavator 01" }).getByRole("button", { name: "Close", exact: true }).last().click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/machinery");
  await page.getByRole("button", { name: "View Excavator 01" }).click();
  await expect(page.getByRole("dialog", { name: "Excavator 01" }).getByRole("button", { name: "Delete record" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("custom metric records hide configuration versions while keeping date guidance", async ({ page }) => {
  await openDemo(page);
  await addDailyWorkFixture(page);
  await page.goto("/custom-tracking/fixture-daily-work-metric");
  await setReportingPreset(page, "All time");
  const records = page.getByRole("region", { name: "Test activity recorded values", exact: true });
  await expect(records).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Configuration" })).toHaveCount(0);
  await expect(records.getByRole("columnheader")).toHaveText(["Sl. No.", "Date", "Quantity (m³)"]);
  await expect(records.getByRole("row").last()).toContainText("0");
  await expect(page.locator("table")).not.toContainText(/Version \d+/);

  await page.getByRole("button", { name: "Add record" }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("The record date determines its dashboard period.");
  await expect(dialog).not.toContainText(/Version \d+/);
  await dialog.getByRole("button", { name: "Close" }).click();

  await records.getByRole("button", { name: /^View Test activity/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit record", exact: true }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("This record keeps its original fields and units.");
  await expect(dialog).not.toContainText(/Version \d+/);
});
