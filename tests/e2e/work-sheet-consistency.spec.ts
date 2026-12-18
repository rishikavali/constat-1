import { openWorkEntry, setReportingPreset } from "./helpers";
import { expect, test } from "@playwright/test";

test("Work Sheet rows and sidebar share active work items while setup stays out of overview summaries", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: "Work Log", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Work Log" })).toBeVisible();
  const summary = page.getByRole("region", { name: "Work Sheet", exact: true });
  await expect(summary).toBeVisible();
  await expect(summary.getByRole("button", { name: "Add work item", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Actions for Work Log group" })).toHaveCount(0);
  await page.goto("/work-log");
  await page.getByRole("tab", { name: "Work items" }).click();
  const items = page.locator(".work-sheet-items-table");
  await expect(items).toBeVisible();
  const beforeRows = await items.locator("tbody tr").count();
  await page.getByRole("button", { name: "Add work item", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Add work item" });
  await form.getByRole("textbox", { name: /Work item name/ }).fill("QA foundation work");
  const unitPicker = form.getByRole("combobox", { name: /^Unit/ });
  await unitPicker.focus();
  await unitPicker.press("Enter");
  await expect(form.getByRole("listbox", { name: /^Unit/ }).getByRole("option", { name: "m³" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(unitPicker).toHaveValue("m³");
  await form.getByRole("button", { name: "Add work item" }).click();

  await expect(items.locator("tbody tr")).toHaveCount(beforeRows + 1);
  await expect(items.getByRole("button", { name: "Edit QA foundation work" })).toHaveCount(1);
  const sidebar = page.locator("#workspace-sidebar");
  await sidebar.getByRole("searchbox", { name: "Search tracking groups and metrics" }).fill("QA foundation work");
  const itemLink = sidebar.getByRole("link", { name: "QA foundation work Work Sheet", exact: true });
  await itemLink.click();
  await expect(page).toHaveURL(/\/work-log\?item=/);
  await expect(page.locator(".work-sheet-filter")).toContainText("QA foundation work");

  await page.goto("/work-activities");
  await setReportingPreset(page, "Today");
  await expect(summary).toBeVisible();
  await expect(summary.getByRole("button", { name: "Add work item", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(summary).toBeVisible();
  await expect(summary.getByRole("button", { name: "Add work item", exact: true })).toHaveCount(0);
  await page.goto("/work-log?tab=items");
  await expect(items.locator("tbody tr")).toHaveCount(beforeRows + 1);
  await expect(items.getByRole("button", { name: "Edit QA foundation work" })).toHaveCount(1);
});

test.describe("mobile Work Sheet unit picker", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("shows preset units on tap and saves preset and custom units", async ({ page }) => {
    await page.goto("/demo-login");
    await page.getByRole("button", { name: "Explore as Super Admin" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/work-log?tab=items");
    await page.getByRole("button", { name: "Add work item" }).click();
    const form = page.getByRole("dialog", { name: "Add work item" });
    await form.getByRole("textbox", { name: /Work item name/ }).fill("Concrete");
    await form.getByRole("combobox", { name: /^Unit/ }).click();
    const units = form.getByRole("listbox", { name: /^Unit/ });
    for (const unit of ["m³", "m²", "metres", "tonnes", "numbers"]) {
      await expect(units.getByRole("option", { name: unit, exact: true })).toBeVisible();
    }
    await units.getByRole("option", { name: "m³", exact: true }).click();
    await expect(form.getByRole("combobox", { name: /^Unit/ })).toHaveValue("m³");
    await form.getByRole("button", { name: "Add work item" }).click();
    await page.getByRole("tab", { name: "Entries" }).click();
    const entry = await openWorkEntry(page, "Concrete");
    await entry.getByRole("spinbutton", { name: /Quantity executed/ }).fill("3");
    await entry.getByRole("button", { name: "Save entry" }).click();
    await page.goto("/work-log");
    await page.reload();
    await expect(page.locator(".work-sheet-register").getByRole("row", { name: /Concrete 3 m³/ })).toBeVisible();

    await page.getByRole("tab", { name: "Work items" }).click();
    await page.getByRole("button", { name: "Add work item", exact: true }).click();
    const customForm = page.getByRole("dialog", { name: "Add work item" });
    await customForm.getByRole("textbox", { name: /Work item name/ }).fill("Custom measure");
    await customForm.getByRole("combobox", { name: /^Unit/ }).click();
    await customForm.getByRole("listbox", { name: /^Unit/ }).getByRole("option", { name: "Add custom unit…" }).click();
    await customForm.getByRole("textbox", { name: /Custom unit/ }).fill("   ");
    await customForm.getByRole("button", { name: "Add work item" }).click();
    await expect(customForm.getByRole("alert")).toHaveText("Enter a unit.");
    await customForm.getByRole("textbox", { name: /Custom unit/ }).fill("running ft");
    await customForm.getByRole("button", { name: "Add work item" }).click();
    await page.getByRole("tab", { name: "Entries" }).click();
    const customEntry = await openWorkEntry(page, "Custom measure");
    await customEntry.getByRole("spinbutton", { name: /Quantity executed/ }).fill("2");
    await customEntry.getByRole("button", { name: "Save entry" }).click();
    await page.goto("/work-log");
    await page.reload();
    await expect(page.locator(".work-sheet-register").getByRole("row", { name: /Custom measure 2 running ft/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
