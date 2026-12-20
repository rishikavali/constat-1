import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import { WORK_QUANTITY, WORK_REMARKS } from "../../src/lib/work-sheet";
import { addWorkItem, setReportingPreset } from "./helpers";
import { createLocalOwnerFixture } from "./local-owner-fixture";

test.use({ reducedMotion: "reduce" });

for (const width of [1440, 390]) {
  test.describe(`Work Sheet entry at ${width}px`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 }, hasTouch: width === 390 });

    test("searches, switches units and saves to the selected work item in one dialog", async ({ page }, info) => {
      const { admin, siteId } = await createLocalOwnerFixture(page, "Work entry QA");
      await page.goto("/work-log?period=All+time");
      for (const [name, unit] of [["Steel", "tonnes"], ["EarthWork", "m³"], ["Concrete", "m³"], ["Piling", "numbers"],
        ["Shuttering", "m²"], ["Paving", "m²"], ["Backfill", "m³"], ["Kerbing", "metres"]])
        await addWorkItem(page, name, unit);
      await page.reload();
      const add = page.locator(".register-toolbar").getByRole("button", { name: "Add entry", exact: true });
      await add.click();
      const form = page.getByRole("dialog", { name: "Add work entry", exact: true });
      const date = form.getByRole("textbox", { name: /^Date/ });
      const selector = form.getByRole("combobox", { name: /^Work item/ });
      const selection = selector.locator("option:checked");
      const search = form.getByRole("combobox", { name: /^Search work item/ });
      const list = form.getByRole("listbox", { name: /^Work item/ });
      const quantity = form.getByRole("spinbutton", { name: /Quantity executed/ });
      const remarks = form.getByRole("textbox", { name: "Remarks" });
      const save = form.getByRole("button", { name: "Save entry" });
      await expect(form).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(1);
      await expect(date).toHaveValue(displayDate(today()));
      await expect(selection).toHaveText("Select work item");
      await expect(search).toHaveCount(0);
      await expect(list).toHaveCount(0);
      const fields = await Promise.all([date, selector, quantity, remarks, save].map(field => field.boundingBox()));
      for (let i = 1; i < fields.length; i++) expect(fields[i]!.y).toBeGreaterThan(fields[i - 1]!.y);
      expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(save).toBeDisabled();
      await form.screenshot({ path: info.outputPath("work-entry.png") });

      const earlier = shiftDay(today(), -1);
      await form.getByLabel("Choose date", { exact: true }).fill(earlier);
      if (width === 390) await selector.tap();
      else await selector.click();
      await expect(search).toBeFocused();
      const options = list.getByRole("option");
      await expect(options).toHaveCount(9);
      const menu = form.locator(".smart-select-menu");
      const anchor = (await selector.boundingBox())!;
      const popup = (await menu.boundingBox())!;
      expect(Math.abs(popup.x - anchor.x)).toBeLessThan(3);
      expect(Math.abs(popup.y - anchor.y - anchor.height)).toBeLessThan(9);
      await expect(menu).toBeInViewport({ ratio: 1 });
      await expect(options.nth(4)).toBeInViewport({ ratio: 1 });
      expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
      await form.screenshot({ path: info.outputPath("work-entry-menu.png") });
      await search.press("ArrowUp");
      await expect(options.last()).toBeInViewport({ ratio: 1 });
      await search.press("Escape");
      await expect(list).toHaveCount(0);
      await expect(selector).toBeFocused();
      await selector.press("Enter");
      await expect(search).toBeFocused();
      await search.fill("steEL");
      await expect(options).toHaveCount(1);
      const steel = list.getByRole("option", { name: "Steel", exact: true });
      if (width === 390) await steel.tap();
      else await steel.click();
      await expect(list).toHaveCount(0);
      await expect(selector).toHaveAttribute("aria-expanded", "false");
      await expect(selection).toHaveText("Steel");
      await expect(quantity).toHaveAccessibleName(/Quantity executed \(tonnes\)/);
      await expect(save).toBeDisabled();
      await form.screenshot({ path: info.outputPath("work-entry-steel.png") });
      await quantity.fill("3.406");
      await remarks.fill("Local progress");
      await expect(save).toBeEnabled();
      await date.fill("");
      await expect(save).toBeDisabled();
      await date.fill(earlier);
      await selector.click();
      await search.fill("missing");
      await expect(list.getByText("No matching options")).toBeVisible();
      await expect(selection).toHaveText("Steel");
      await search.fill("earth");
      await search.press("ArrowDown");
      await search.press("Enter");
      await expect(list).toHaveCount(0);
      await expect(selection).toHaveText("EarthWork");
      await expect(quantity).toHaveAccessibleName(/Quantity executed \(m³\)/);
      await expect(quantity).toHaveValue("");
      await expect(date).toHaveValue(displayDate(earlier));
      await expect(remarks).toHaveValue("Local progress");
      await expect(save).toBeDisabled();
      await quantity.fill("12.5");
      await selector.click();
      await search.fill("concrete");
      await search.press("Enter");
      await expect(selection).toHaveText("Concrete");
      await expect(quantity).toHaveValue("12.5");
      await selector.click();
      await list.getByRole("option", { name: "EarthWork", exact: true }).click();
      await expect(selection).toHaveText("EarthWork");
      await form.screenshot({ path: info.outputPath("work-entry-selected.png") });
      if (width === 390) await page.setViewportSize({ width: 320, height: 540 });
      await expect(form.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
      await expect(save).toBeInViewport({ ratio: 1 });
      await save.click();
      await expect(form).toBeHidden();
      await page.reload();
      await expect(page.getByRole("row", { name: /EarthWork 12.5 m³/ })).toBeVisible();
      await add.click();
      await selector.click();
      await expect(options.nth(4)).toBeInViewport({ ratio: 1 });
      await search.fill("Steel");
      await search.press("Enter");
      await expect(selection).toHaveText("Steel");
      await expect(remarks).toHaveValue("");
      await quantity.fill("3.406");
      await save.click();
      await expect(form).toBeHidden();
      await page.reload();
      await expect(page.getByRole("row", { name: /Steel 3.406 tonnes/ })).toBeVisible();
      const saved = await admin.from("custom_tracking_entries").select("record_date, definition_id, parameter_values").eq("project_id", siteId);
      expect(saved.error).toBeNull();
      const items = await admin.from("custom_tracking_definitions").select("id, name").eq("project_id", siteId);
      expect(items.error).toBeNull();
      expect(saved.data).toHaveLength(2);
      for (const [name, day, amount, note] of [["EarthWork", earlier, "12.5", "Local progress"], ["Steel", today(), "3.406", ""]]) {
        const id = items.data!.find(item => item.name === name)!.id;
        expect(saved.data!.find(row => row.definition_id === id)).toMatchObject({
          record_date: day, parameter_values: { [WORK_QUANTITY]: amount, [WORK_REMARKS]: note },
        });
      }
    });
  });
}

for (const width of [1440, 390]) {
  test(`Add and Edit work item share the compact layout at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await createLocalOwnerFixture(page, "Compact work item QA");
    await expect(page.getByRole("heading", { name: "Today on site", exact: true })).toBeVisible();
    await page.goto("/work-log");
    await page.getByRole("tab", { name: "Work items", exact: true }).click();
    const addTrigger = page.getByRole("button", { name: "Add work item", exact: true });
    await addTrigger.click();
    const add = page.getByRole("dialog", { name: "Add work item", exact: true });
    const edit = page.getByRole("dialog", { name: "Edit work item", exact: true });
    const chooseUnit = async (dialog: typeof add, value: string) => {
      await dialog.getByRole("combobox", { name: /^Unit/ }).click();
      await dialog.getByRole("listbox", { name: /^Unit/ }).getByRole("option", { name: value, exact: true }).click();
    };
    const positions = async (dialog: typeof add) => {
      const name = (await dialog.getByRole("textbox", { name: /Work item name/ }).boundingBox())!;
      const unit = (await dialog.getByRole("combobox", { name: /^Unit/ }).boundingBox())!;
      const rate = (await dialog.getByRole("spinbutton").boundingBox())!;
      expect(Math.abs(name.x - unit.x)).toBeLessThan(1);
      if (width === 390) {
        expect(Math.abs(name.width - unit.width)).toBeLessThan(1);
        expect(rate.y).toBeGreaterThan(unit.y + unit.height);
      } else {
        expect(Math.abs(unit.y - rate.y)).toBeLessThan(1);
        expect(rate.x).toBeGreaterThan(unit.x + unit.width);
      }
      expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      const dialogBox = (await dialog.boundingBox())!;
      const footer = (await dialog.locator(".work-item-actions").boundingBox())!;
      expect(Math.abs(dialogBox.y + dialogBox.height - footer.y - footer.height)).toBeLessThan(2);
      return name.width;
    };
    await expect(add.getByRole("spinbutton")).toBeDisabled();
    await expect(add.locator(".work-item-rate-suffix")).toHaveCount(0);
    await expect(add.getByRole("button", { name: "Remove work item" })).toHaveCount(0);
    await add.getByRole("button", { name: "Cancel" }).click();
    await expect(add).toBeHidden();
    await addTrigger.click();
    await add.getByRole("textbox", { name: /Work item name/ }).fill("QA compact earthwork");
    await chooseUnit(add, "m²");
    await expect(add.locator(".work-item-rate-suffix")).toHaveText("per m²");
    await chooseUnit(add, "m³");
    await expect(add.locator(".work-item-rate-prefix")).toHaveText("₹");
    await expect(add.locator(".work-item-rate-suffix")).toHaveText("per m³");
    await add.getByRole("spinbutton", { name: /Rate per m³/ }).fill("138");
    const addNameWidth = await positions(add);
    await page.screenshot({ path: info.outputPath(`add-work-item-${width}.png`) });
    await add.getByRole("button", { name: "Add work item", exact: true }).click();
    await expect(add).toBeHidden();

    const row = page.getByRole("button", { name: "Edit QA compact earthwork", exact: true });
    await row.click();
    expect(Math.abs(await positions(edit) - addNameWidth)).toBeLessThan(1);
    const remove = edit.getByRole("button", { name: "Remove work item", exact: true });
    const cancel = edit.getByRole("button", { name: "Cancel" });
    const save = edit.getByRole("button", { name: "Save work item" });
    const removeBox = (await remove.boundingBox())!;
    const cancelBox = (await cancel.boundingBox())!;
    const saveBox = (await save.boundingBox())!;
    expect(saveBox.x).toBeGreaterThan(cancelBox.x + cancelBox.width);
    if (width === 390) expect(removeBox.y).toBeGreaterThan(saveBox.y + saveBox.height);
    else {
      expect(Math.abs(removeBox.y - cancelBox.y)).toBeLessThan(1);
      expect(removeBox.x + removeBox.width).toBeLessThan(cancelBox.x);
    }
    await expect(edit.getByText("Edit custom fields")).toHaveCount(0);
    await expect(edit.getByRole("spinbutton", { name: /Rate per m³/ })).toHaveValue("138");
    await page.screenshot({ path: info.outputPath(`edit-work-item-${width}.png`) });
    await chooseUnit(edit, "Add custom unit…");
    await edit.getByRole("textbox", { name: /Custom unit/ }).fill("running ft");
    await expect(edit.locator(".work-item-rate-suffix")).toHaveText("per running ft");
    await edit.getByRole("spinbutton", { name: /Rate per running ft/ }).fill("42");
    await save.click();
    await expect(edit).toBeHidden();
    await row.click();
    await expect(edit.getByRole("spinbutton", { name: /Rate per running ft/ })).toHaveValue("42");
    await chooseUnit(edit, "m³");
    await expect(edit.getByRole("spinbutton", { name: /Rate per m³/ })).toHaveValue("138");
    await cancel.click();
    await page.getByRole("alertdialog", { name: "Unsaved changes" }).getByRole("button", { name: "Discard changes" }).click();
    await expect(edit).toBeHidden();
    await row.click();
    await expect(edit.getByRole("spinbutton", { name: /Rate per running ft/ })).toHaveValue("42");
  });
}

test("the registered editor retains a failed draft, revalues entries, and preserves removed work", async ({ page }) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(12_000);
  await createLocalOwnerFixture(page, "Work rates QA");
  await expect(page.getByRole("heading", { name: "Today on site", exact: true })).toBeVisible();
  await page.goto("/work-log");
  const itemsTab = page.getByRole("tab", { name: "Work items", exact: true });
  const entriesTab = page.getByRole("tab", { name: "Entries", exact: true });
  await itemsTab.click();
  await page.getByRole("button", { name: "Add work item", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add work item", exact: true });
  await add.getByRole("textbox", { name: /Work item name/ }).fill("QA excavation");
  await add.getByRole("combobox", { name: /^Unit/ }).click();
  await add.getByRole("listbox", { name: /^Unit/ }).getByRole("option", { name: "m³", exact: true }).click();
  await add.getByRole("spinbutton", { name: /Rate per m³/ }).fill("200");
  await add.getByRole("button", { name: "Add work item", exact: true }).click();
  await expect(add).toBeHidden();
  await entriesTab.click();
  await page.getByRole("button", { name: "Add entry", exact: true }).first().click();
  const first = page.getByRole("dialog", { name: "Add work entry" });
  const firstItem = first.getByRole("combobox", { name: /^Work item/ });
  await expect(firstItem.locator("option:checked")).toHaveText("QA excavation");
  await firstItem.click();
  await expect(first.getByRole("listbox", { name: /^Work item/ })).toBeVisible();
  await expect(first.getByRole("combobox", { name: /^Search work item/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(firstItem).toHaveAttribute("aria-expanded", "false");
  const earlier = shiftDay(today(), -1);
  await first.locator('input[type="date"]').fill(earlier);
  await first.getByRole("spinbutton", { name: /Quantity executed/ }).fill("100");
  await first.getByRole("textbox", { name: "Remarks" }).fill("Keep this note");
  await first.getByRole("button", { name: "Save entry", exact: true }).click();
  await expect(first).toBeHidden();

  await itemsTab.click();
  await page.getByRole("button", { name: "Edit QA excavation", exact: true }).press("Enter");
  const editor = page.getByRole("dialog", { name: "Edit work item", exact: true });
  const name = editor.getByRole("textbox", { name: /Work item name/ });
  const rate = editor.getByRole("spinbutton", { name: /Rate per m³/ });
  await expect(rate).toHaveValue("200");
  await name.fill("QA earthwork");
  await rate.fill("250");
  const save = editor.getByRole("button", { name: "Save work item", exact: true });
  const rpc = "**/rest/v1/rpc/save_work_item_with_rate";
  await page.route(rpc, route => route.fulfill({
    status: 422, json: { code: "23514", message: "QA temporary save failure" },
  }), { times: 1 });
  await save.click();
  await expect(editor.getByRole("alert")).toHaveText("QA temporary save failure");
  await expect(name).toHaveValue("QA earthwork");
  await expect(rate).toHaveValue("250");
  await save.click();
  await expect(editor).toBeHidden();

  await entriesTab.click();
  await setReportingPreset(page, "All time");
  const recorded = page.getByRole("button", { name: /View QA earthwork on/ }).first();
  await recorded.press("Enter");
  const details = page.getByRole("dialog", { name: /^QA earthwork ·/ });
  await expect(details.getByText("₹25,000", { exact: true })).toBeVisible();
  await expect(details.getByText("100 m³", { exact: true })).toBeVisible();
  await expect(details.getByText("Keep this note", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: "Add entry", exact: true }).first().click();
  const second = page.getByRole("dialog", { name: "Add work entry" });
  await expect(second.getByRole("combobox", { name: /^Work item/ }).locator("option:checked")).toHaveText("QA earthwork");
  await second.getByRole("spinbutton", { name: /Quantity executed/ }).fill("4");
  await second.getByRole("button", { name: "Save entry", exact: true }).click();
  await expect(second).toBeHidden();

  await page.goto("/dashboard");
  await expect(page.getByRole("region", { name: "Total work done", exact: true }).locator(".dashboard-work-value-footer")).toContainText("₹26,000");
  await page.goto("/work-activities");
  await expect(page.getByRole("region", { name: "Work Sheet", exact: true }).locator("tfoot")).toContainText("₹26,000");
  await page.goto("/data");
  await page.getByRole("combobox", { name: "Report", exact: true }).selectOption("work-log");
  await expect(page.getByRole("region", { name: "Report preview", exact: true })).toContainText("₹26,000");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export report", exact: true }).click();
  const csv = await readFile((await (await downloading).path())!, "utf8");
  expect(csv).toContain('"Total value of work recorded","₹26,000"');
  await page.getByRole("button", { name: /Report date range:/ }).click();
  await page.getByRole("menuitem", { name: "Custom", exact: true }).click();
  const period = page.getByRole("dialog", { name: "Custom date range" });
  await period.getByRole("textbox", { name: "From", exact: true }).fill(earlier);
  await period.getByRole("textbox", { name: "To", exact: true }).fill(earlier);
  await period.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByRole("region", { name: "Report preview", exact: true })).toContainText("₹25,000");

  await page.goto("/work-log");
  await itemsTab.click();
  await page.getByRole("button", { name: "Edit QA earthwork", exact: true }).press("Enter");
  await editor.getByRole("button", { name: "Remove work item", exact: true }).click();
  const remove = page.getByRole("dialog", { name: "Remove QA earthwork?" });
  await remove.getByRole("button", { name: "Remove work item", exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "Work items", exact: true })).toContainText("No work items yet");
  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: /Removed items/ }).click();
  const restore = page.getByRole("button", { name: "Restore QA earthwork", exact: true });
  await restore.click();
  await expect(restore).toHaveCount(0);
  await page.goto("/dashboard");
  await expect(page.getByRole("region", { name: "Total work done", exact: true }).locator(".dashboard-work-value-footer")).toContainText("₹26,000");
});
