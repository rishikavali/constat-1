import { expect, test, type Page } from "@playwright/test";
import { businessDay } from "../../src/lib/entry-edit-window";
import { displayDate, shiftDay } from "../../src/lib/format";
import { setReportingPreset } from "./helpers";

async function demo(page: Page, width = 1440, role = "Super Admin") {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: `Explore as ${role}` }).click();
  await expect(page).toHaveURL(role === "Employee" ? /\/on-site$/ : /\/dashboard$/);
}

async function addStoreItem(page: Page, name: string, status = "Active") {
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add item" });
  await dialog.getByLabel("Item name").fill(name);
  await dialog.getByLabel("Status").selectOption(status);
  await dialog.getByRole("button", { name: "Add item", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText(status);
}

async function recordStoreUsage(page: Page, item: string, used: "Yes" | "No", existing = false) {
  await page.getByRole("button", { name: "Record usage", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Save usage" })).toBeDisabled();
  await dialog.getByRole("combobox", { name: /^Item/ }).selectOption({ label: item });
  await expect(dialog).toHaveAccessibleName(existing ? "Edit usage" : "Record usage");
  if (!existing) await expect(dialog.getByRole("combobox", { name: /^Usage/ })).toHaveValue("");
  await dialog.getByRole("combobox", { name: /^Usage/ }).selectOption(used);
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toBeHidden();
}

test("Stores keeps Items independent of dated Usage, updates a saved mark and totals only recorded dates", async ({ page }) => {
  await demo(page, 390);
  await page.goto("/stores");
  await expect(page.getByRole("heading", { name: "Stores", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Items" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: /^Date range:/ })).toHaveCount(0);
  await addStoreItem(page, "QA tile cutter");
  await addStoreItem(page, "QA idle generator");
  await addStoreItem(page, "QA maintenance pump", "Maintenance");
  await page.getByRole("tab", { name: "Usage", exact: true }).click();
  await setReportingPreset(page, "Today");
  await recordStoreUsage(page, "QA tile cutter", "No");
  await recordStoreUsage(page, "QA tile cutter", "Yes", true);
  await recordStoreUsage(page, "QA idle generator", "No");
  await page.reload();
  const cutter = page.locator(".stores-usage-table tbody tr").filter({ hasText: "QA tile cutter" });
  await expect(cutter).toHaveCount(1);
  await expect(cutter.locator("td").last()).toHaveText("Used");
  await page.getByPlaceholder("Search usage…").fill("tile cutter");
  await expect(page.locator(".stores-usage-table tbody tr")).toHaveCount(1);
  await cutter.getByRole("button", { name: /View usage for QA tile cutter/ }).press("Enter");
  const details = page.getByRole("dialog");
  await expect(details).toContainText("Used");
  await details.getByRole("button", { name: "Delete record" }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toContainText(`QA tile cutter on ${displayDate(businessDay())}`);
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await details.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(cutter).toHaveCount(1);

  await page.goto("/tracking-groups/Site%20Operations");
  const summary = page.locator("section[aria-labelledby=stores-summary-heading]");
  await expect(summary.getByRole("columnheader")).toHaveText(["Sl. No.", "Item", "Days used", "Last used"]);
  const summaryRow = (name: string) => summary.getByRole("row").filter({ hasText: name });
  await expect(summaryRow("QA tile cutter").getByRole("cell").nth(2)).toHaveText("1");
  await expect(summaryRow("QA tile cutter").getByRole("cell").nth(3)).toHaveText(displayDate(businessDay()));
  await expect(summaryRow("QA idle generator").getByRole("cell").nth(2)).toHaveText("0");
  await expect(summaryRow("QA maintenance pump").getByRole("cell").nth(2)).toHaveText("—");
  await expect(summary.getByText("Only recorded days are counted.")).toBeVisible();
  await summaryRow("QA tile cutter").getByRole("cell").last().click({ force: true });
  await expect(page).toHaveURL(/\/stores\?tab=usage&/);
  const url = new URL(page.url());
  expect(url.pathname).toBe("/stores");
  expect(url.searchParams.get("tab")).toBe("usage");
  expect(url.searchParams.get("period")).toBe("Today");
  expect(url.searchParams.get("itemId")).toBeTruthy();
  await expect(page.locator(".stores-usage-table tbody tr")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Work Log rolls up date-wise entries and opens the latest five diary records", async ({ page }) => {
  await demo(page);
  const dates = Array.from({ length: 7 }, (_, index) => shiftDay(businessDay(), -index));
  await page.evaluate(dates => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const entry = db.customTrackingEntries.find((row: { id: string }) => row.id === "demo-earth-work-entry");
    db.customTrackingEntries = [entry];
    db.defaultTrackingEntries = db.defaultTrackingEntries.filter((row: { id: string }) => row.id !== "demo-prior-diary-entry");
    entry.date = dates[0];
    for (const [index, quantity, date] of [[1, "3", dates[0]], [2, "6", dates[4]]] as const) {
      db.customTrackingEntries.push({ ...entry, id: `qa-work-${index}`, date,
        values: { ...entry.values, work_sheet_quantity: quantity, work_sheet_remarks: `QA entry ${index}` } });
    }
    db.workItemRateEvents = [{ id: "qa-rate", projectId: entry.projectId, definitionId: entry.definitionId,
      unit: "m³", rate: 100, effectiveAt: "2020-01-01T00:00:00.000Z" }];
    const diary = db.defaultTrackingEntries.find((row: { id: string }) => row.id === "demo-work-diary-entry");
    diary.date = dates[0];
    dates.slice(1).forEach((date, index) => db.defaultTrackingEntries.push({
      ...diary, id: `qa-diary-${index}`, date, values: { ...diary.values, date, works: `Daily QA record ${index + 1}` }, diaryPhotos: [],
    }));
    localStorage.setItem(key, JSON.stringify(db));
  }, dates);

  await page.goto("/work-activities");
  await setReportingPreset(page, "All time");
  const sheet = page.getByRole("region", { name: "Work Sheet", exact: true });
  const diary = page.getByRole("region", { name: "Work Diary", exact: true });
  await expect(sheet.getByRole("row").filter({ hasText: "Earth Work" })).toContainText("21");
  await expect(sheet.locator("tfoot")).toContainText("₹2,100");
  await expect(diary.locator("tbody tr")).toHaveCount(5);
  await expect(diary.locator("tbody tr").last()).toContainText("Daily QA record 4");
  await expect(diary.getByText("Days recorded", { exact: true }).locator("..")).toContainText("7");
  await diary.locator("tbody tr").first().locator("td").first().click({ force: true });
  await expect(page).toHaveURL(/\/daily-work-notes\?entry=demo-work-diary-entry&/);
  const diaryDetails = page.getByRole("dialog");
  await expect(diaryDetails).toContainText("Completed excavation for the pier footing.");
  await expect(diaryDetails.locator("img").first()).toBeVisible();
  await expect(diaryDetails.getByRole("button", { name: "Edit record" })).toBeVisible();
  await page.goBack();

  await setReportingPreset(page, "Today");
  const summaryRow = sheet.getByRole("row").filter({ hasText: "Earth Work" });
  await expect(summaryRow).toContainText("15");
  await expect(sheet.locator("tfoot")).toContainText("₹1,500");
  await expect(diary.locator("tbody tr")).toHaveCount(1);
  await summaryRow.getByRole("cell").last().click({ force: true });
  await expect(page).toHaveURL(/\/work-log\?item=demo-earth-work&period=Today/);
  const register = page.locator(".work-sheet-register");
  await expect(register.getByRole("columnheader")).toHaveText(["Sl. No.", "Date", "Work item", "Quantity executed", "Unit"]);
  await expect(register.locator("tbody tr")).toHaveCount(2);
  const qaRow = register.locator("tbody tr").filter({ has: page.getByRole("cell", { name: "3", exact: true }) });
  await qaRow.locator("td").last().click({ force: true });
  const view = page.getByRole("dialog");
  await expect(view).toContainText("QA entry 1");
  await view.getByRole("button", { name: "Edit record" }).click();
  await view.getByRole("spinbutton", { name: /Quantity executed/ }).fill("4.5");
  await view.getByRole("button", { name: "Save entry" }).click();
  await expect(view).toBeHidden();
  await page.reload();
  const edited = register.locator("tbody tr").filter({ hasText: "4.5" });
  await expect(edited).toHaveCount(1);
  await edited.getByRole("button", { name: /View Earth Work/ }).press("Enter");
  await view.getByRole("button", { name: "Delete record" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete record" }).click();
  await expect(view).toBeHidden();
  await expect(register.locator("tbody tr")).toHaveCount(1);
  await page.reload();
  await expect(register.locator("tbody tr")).toHaveCount(1);
  await expect(register).toContainText("12");
  await page.goto("/work-activities");
  await expect(sheet.locator("tfoot")).toContainText("₹1,200");
});

test("Work Sheet aligns search, tabs and actions in the Stores toolbar", async ({ page }) => {
  await demo(page);
  await page.goto("/stores");
  const selectedTabStyle = (element: Element) => {
    const style = getComputedStyle(element);
    return { height: element.getBoundingClientRect().height, padding: style.padding,
      fontSize: style.fontSize, background: style.backgroundColor, color: style.color, radius: style.borderRadius };
  };
  const storesStyle = await page.getByRole("tablist", { name: "Stores sections" })
    .locator('[aria-selected="true"]').evaluate(selectedTabStyle);

  await page.goto("/work-log");
  const toolbar = page.locator(".work-sheet-page .register-toolbar");
  const tabs = toolbar.getByRole("tablist", { name: "Work Sheet sections" });
  await expect(toolbar).toHaveCount(1);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [label, placeholder, action] of [
      ["Entries", "Search work entries…", "Add entry"],
      ["Work items", "Search work items…", "Add work item"],
    ] as const) {
      await tabs.getByRole("tab", { name: label, exact: true }).click();
      await expect(toolbar.getByRole("textbox", { name: placeholder })).toBeVisible();
      await expect(toolbar.getByRole("button", { name: action, exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Date range:/ })).toBeVisible();
      const controls = await toolbar.evaluate(element => {
        const bounds = (selector: string) => element.querySelector(selector)!.getBoundingClientRect();
        const search = bounds(".register-toolbar-search");
        const tabs = bounds(".register-toolbar-toggle");
        const actions = bounds(".register-toolbar-actions");
        return {
          searchBesideTabs: search.right <= tabs.left && Math.abs(search.top - tabs.top) <= 1,
          actionsOnSameRow: Math.abs(search.top - actions.top) <= 1,
          actionsAtRightEdge: Math.abs(element.getBoundingClientRect().right - actions.right) <= 1,
        };
      });
      expect(controls.searchBesideTabs).toBe(true);
      expect(controls.actionsAtRightEdge).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 1440) {
        expect(controls.actionsOnSameRow).toBe(true);
        await expect.poll(() => tabs.locator('[aria-selected="true"]').evaluate(selectedTabStyle)).toEqual(storesStyle);
      }
    }
  }
  const itemSearch = toolbar.getByRole("textbox", { name: "Search work items…" });
  await itemSearch.fill("no matching item");
  await expect(page.getByText("No matching work items", { exact: true })).toBeVisible();
  await tabs.getByRole("tab", { name: "Entries", exact: true }).click();
  await expect(toolbar.getByRole("textbox", { name: "Search work entries…" })).toHaveValue("");
  await tabs.getByRole("tab", { name: "Work items", exact: true }).click();
  await expect(itemSearch).toHaveValue("no matching item");
  await itemSearch.fill("Earth");
  await expect(page.getByRole("tabpanel", { name: "Work items", exact: true }).getByRole("row").last()).toContainText("Earth Work");
});

test("mobile Work Sheet adds and edits an item directly while preserving recorded units", async ({ page }) => {
  await demo(page, 390);
  await page.goto("/work-log");
  const entriesTab = page.getByRole("tab", { name: "Entries", exact: true });
  const itemsTab = page.getByRole("tab", { name: "Work items", exact: true });
  await entriesTab.press("ArrowRight");
  await expect(itemsTab).toBeFocused();
  await expect(itemsTab).toHaveAttribute("aria-selected", "true");
  const items = page.getByRole("tabpanel", { name: "Work items", exact: true });
  await expect(items.getByRole("columnheader")).toHaveText(["Work item", "Unit", "Rate (₹/unit)"]);
  await page.locator(".work-sheet-page .register-toolbar").getByRole("button", { name: "Add work item", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add work item" });
  await add.getByRole("textbox", { name: /Work item name/ }).fill("QA piling");
  await add.getByRole("combobox", { name: /Unit/ }).click();
  await add.getByRole("listbox", { name: /Unit/ }).getByRole("option", { name: "m³", exact: true }).click();
  await add.getByRole("spinbutton", { name: /Rate per m³/ }).fill("200");
  await add.getByRole("button", { name: "Save work item" }).click();
  await expect(add).toBeHidden();
  await entriesTab.click();
  await page.getByRole("button", { name: "Add entry", exact: true }).first().click();
  const chooser = page.getByRole("dialog", { name: "Choose a work item to record" });
  await chooser.getByLabel("Work item").selectOption({ label: "QA piling" });
  await chooser.getByRole("button", { name: "Continue" }).click();
  const entry = page.getByRole("dialog", { name: "Add QA piling entry" });
  const quantity = entry.getByRole("spinbutton", { name: /Quantity executed/ });
  const save = entry.getByRole("button", { name: "Save entry" });
  await quantity.fill("-1");
  await save.click();
  await expect(quantity).toBeFocused();
  await expect(quantity).toHaveAccessibleDescription(/quantity.*(?:negative|zero|0)/i);
  await quantity.fill("3.5");
  await save.click();
  await expect(entry).toBeHidden();
  await page.reload();
  const row = page.locator(".work-sheet-register tbody tr").filter({ hasText: "QA piling" });
  await expect(row.getByRole("cell").nth(3)).toHaveText("3.5");
  await expect(row.getByRole("cell").nth(4)).toHaveText("m³");
  await row.getByRole("button", { name: /View QA piling/ }).press("Enter");
  const details = page.getByRole("dialog", { name: /^QA piling ·/ });
  await expect(details.getByText("₹700", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Close", exact: true }).first().click();
  await itemsTab.click();
  await page.setViewportSize({ width: 320, height: 800 });
  await items.getByRole("button", { name: "Edit QA piling", exact: true }).press("Enter");
  const edit = page.getByRole("dialog", { name: "Edit work item", exact: true });
  await expect(edit.getByRole("textbox", { name: /Work item name/ })).toHaveValue("QA piling");
  const rate = edit.getByRole("spinbutton", { name: /Rate per m³/ });
  await expect(rate).toHaveValue("200");
  await rate.fill("250");
  await expect(edit.getByText("Changing this rate updates the value of all existing and future entries for this work item.")).toBeVisible();
  await edit.getByRole("button", { name: "Save work item" }).click();
  await expect(edit).toBeHidden();
  await expect(items.getByRole("row", { name: /QA piling/ })).toContainText("₹250");
  await entriesTab.click();
  await row.getByRole("button", { name: /View QA piling/ }).press("Enter");
  await expect(details.getByText("₹875", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Close", exact: true }).first().click();
  await itemsTab.click();
  await items.getByRole("button", { name: "Edit QA piling", exact: true }).press("Enter");
  await edit.getByRole("combobox", { name: /Unit/ }).click();
  await edit.getByRole("listbox", { name: /Unit/ }).getByRole("option", { name: "Add custom unit…" }).click();
  await edit.getByRole("textbox", { name: /Custom unit/ }).fill("running ft");
  await edit.getByRole("spinbutton", { name: /Rate per running ft/ }).fill("0");
  await edit.getByRole("button", { name: "Save work item" }).click();
  await expect(edit).toBeHidden();
  await expect(items.getByRole("row", { name: /QA piling/ })).toContainText("₹0");
  await entriesTab.click();
  await expect(row.getByRole("cell").nth(4)).toHaveText("m³");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("employee drill-downs keep quantities visible and exclude valuation and item configuration", async ({ page }) => {
  await demo(page, 390, "Employee");
  await page.evaluate(() => {
    const key = "constat.accounts.v1";
    const accounts = JSON.parse(localStorage.getItem(key)!);
    const membership = accounts.memberships.find((row: { userId: string }) => row.userId === "user-demo-employee");
    membership.trackingMetricIds = ["custom:demo-earth-work"];
    membership.trackingViewMetricIds = ["work-log", "daily-work-notes", "custom:demo-earth-work"];
    localStorage.setItem(key, JSON.stringify(accounts));
  });
  await page.goto("/work-activities");
  await expect(page).toHaveURL(/\/on-site\?access=summary$/);
  const onSite = page.getByRole("region", { name: "On site", exact: true });
  await onSite.getByRole("link", { name: "Earth Work", exact: true }).click();
  await expect(page.locator(".work-sheet-register").getByRole("cell", { name: "Earth Work", exact: true })).toBeVisible();
  await expect(page.getByText("Rate (₹/unit)", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Total value of work recorded", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "← Daily report", exact: true })).toHaveAttribute("href", /^\/on-site\?/);
  await expect(page.getByRole("button", { name: /Add work item|Manage work items/ })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Work items", exact: true })).toHaveCount(0);
});

test("a summary rate control opens the authorized rate editor with the selected period", async ({ page }) => {
  await demo(page);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    db.workItemRateEvents = [];
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/work-activities");
  await setReportingPreset(page, "7 days");
  const sheet = page.getByRole("region", { name: "Work Sheet", exact: true });
  const action = sheet.getByRole("link", { name: "Set rate", exact: true }).first();
  await expect(action).toHaveCSS("text-decoration-line", "none");
  await action.click();
  const editor = page.getByRole("dialog", { name: "Edit work item", exact: true });
  await expect(editor.getByRole("textbox", { name: /Work item name/ })).toHaveValue("Earth Work");
  const params = new URL(page.url()).searchParams;
  expect(params.get("item")).toBe("demo-earth-work");
  expect(params.get("period")).toBe("7 days");
  expect(params.get("rate")).toBe("1");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
