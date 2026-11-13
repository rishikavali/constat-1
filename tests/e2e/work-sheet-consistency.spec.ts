import { expect, test } from "@playwright/test";

test("Work Sheet rows and sidebar share active work items while setup stays out of overview summaries", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: "Work Log", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Work Log" })).toBeVisible();
  const sheetCard = page.locator(".group-stat-card").filter({ has: page.getByRole("heading", { name: "Work Sheet" }) });
  await expect(sheetCard).toHaveCount(0);
  await page.goto("/work-log");
  const beforeRows = await page.locator(".work-sheet-table tbody tr").count();
  await page.goto("/work-activities");

  await page.getByRole("button", { name: "Actions for Work Log group" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Add work item", "Add custom metric", "Manage group"]);
  await page.getByRole("menuitem", { name: "Add work item" }).click();
  const form = page.getByRole("dialog", { name: "Add work item" });
  await form.getByRole("textbox", { name: "Description of work *" }).fill("QA foundation work");
  const unitPicker = form.getByRole("combobox", { name: "Unit *" });
  await unitPicker.focus();
  await unitPicker.press("Enter");
  await expect(form.getByRole("listbox", { name: "Unit *" }).getByRole("option", { name: "m³" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(unitPicker).toHaveValue("m³");
  await form.getByRole("button", { name: "Save work item" }).click();

  await page.goto("/work-log");
  await expect(page.locator(".work-sheet-table tbody tr")).toHaveCount(beforeRows + 1);
  const rowLink = page.locator(".work-sheet-table").getByRole("link", { name: "QA foundation work" });
  await expect(rowLink).toHaveCount(1);
  const href = await rowLink.getAttribute("href");
  await expect(page.locator("#workspace-sidebar").getByRole("link", { name: "QA foundation work" })).toHaveAttribute("href", href!);
  await rowLink.click();
  await expect(page).toHaveURL(new RegExp(`${href!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(page.getByRole("heading", { name: "QA foundation work" })).toBeVisible();

  await page.goto("/work-activities");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("Today");
  await expect(sheetCard).toHaveCount(0);
  await page.reload();
  await expect(sheetCard).toHaveCount(0);
  await page.goto("/work-log");
  await expect(page.locator(".work-sheet-table tbody tr")).toHaveCount(beforeRows + 1);
  await expect(page.locator(".work-sheet-table").getByRole("link", { name: "QA foundation work" })).toHaveCount(1);
});

test.describe("mobile Work Sheet unit picker", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("shows preset units on tap and saves preset and custom units", async ({ page }) => {
    await page.goto("/demo-login");
    await page.getByRole("button", { name: "Explore as Super Admin" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/work-log");
    await page.getByRole("button", { name: "Add work item" }).click();
    const form = page.getByRole("dialog", { name: "Add work item" });
    await form.getByRole("textbox", { name: "Description of work *" }).fill("Concrete");
    await form.getByRole("combobox", { name: "Unit *" }).click();
    const units = form.getByRole("listbox", { name: "Unit *" });
    for (const unit of ["m³", "m²", "metres", "tonnes", "numbers"]) {
      await expect(units.getByRole("option", { name: unit, exact: true })).toBeVisible();
    }
    await units.getByRole("option", { name: "m³", exact: true }).click();
    await expect(form.getByRole("combobox", { name: "Unit *" })).toHaveValue("m³");
    await form.getByRole("button", { name: "Save work item" }).click();
    await page.locator(".work-sheet-table").getByRole("link", { name: "Concrete", exact: true }).click();
    await page.getByRole("button", { name: "Add entry" }).first().click();
    const entry = page.getByRole("dialog", { name: "Add Concrete entry" });
    await entry.getByRole("spinbutton", { name: "Quantity executed (m³) *" }).fill("3");
    await entry.getByRole("button", { name: "Save entry" }).click();
    await page.goto("/work-log");
    await page.reload();
    await expect(page.locator(".work-sheet-table").getByRole("row", { name: /Concrete 3 m³/ })).toBeVisible();

    await page.goto("/work-activities");
    await page.getByRole("button", { name: "Actions for Work Log group" }).click();
    await page.getByRole("menuitem", { name: "Add work item" }).click();
    const customForm = page.getByRole("dialog", { name: "Add work item" });
    await customForm.getByRole("textbox", { name: "Description of work *" }).fill("Custom measure");
    await customForm.getByRole("combobox", { name: "Unit *" }).click();
    await customForm.getByRole("listbox", { name: "Unit *" }).getByRole("option", { name: "Add custom unit…" }).click();
    await customForm.getByRole("textbox", { name: "Custom unit *" }).fill("   ");
    await customForm.getByRole("button", { name: "Save work item" }).click();
    await expect(customForm.getByRole("alert")).toHaveText("Enter a unit.");
    await customForm.getByRole("textbox", { name: "Custom unit *" }).fill("running ft");
    await customForm.getByRole("button", { name: "Save work item" }).click();
    await page.goto("/work-log");
    await page.locator(".work-sheet-table").getByRole("link", { name: "Custom measure" }).click();
    await page.getByRole("button", { name: "Add entry" }).first().click();
    const customEntry = page.getByRole("dialog", { name: "Add Custom measure entry" });
    await customEntry.getByRole("spinbutton", { name: "Quantity executed (running ft) *" }).fill("2");
    await customEntry.getByRole("button", { name: "Save entry" }).click();
    await page.goto("/work-log");
    await page.reload();
    await expect(page.locator(".work-sheet-table").getByRole("row", { name: /Custom measure 2 running ft/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
