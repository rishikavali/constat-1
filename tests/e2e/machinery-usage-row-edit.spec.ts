import { expect, test } from "@playwright/test";

test("editing one machine from the usage list preserves the other machine and its record", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/daily-machinery-usage");

  await page.getByRole("button", { name: "Record usage" }).click();
  let dialog = page.getByRole("dialog", { name: "Record usage" });
  await dialog.getByRole("combobox", { name: "Machine 1", exact: true }).selectOption({ label: "Excavator 01" });
  await dialog.getByRole("spinbutton", { name: "Excavator 01 usage" }).fill("2");
  await dialog.getByRole("combobox", { name: "Excavator 01 meter unit" }).selectOption("Hours");
  await dialog.getByRole("button", { name: "+ Add machine" }).click();
  await dialog.getByRole("combobox", { name: "Machine 2", exact: true }).selectOption({ label: "Concrete Mixer 01" });
  await dialog.getByRole("spinbutton", { name: "Concrete Mixer 01 usage" }).fill("3");
  await dialog.getByRole("combobox", { name: "Concrete Mixer 01 meter unit" }).selectOption("Hours");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toHaveCount(0);

  const table = page.locator(".machinery-usage-records-table");
  const excavator = table.getByRole("row").filter({ hasText: "Excavator 01" });
  const mixer = table.getByRole("row").filter({ hasText: "Concrete Mixer 01" });
  await expect(excavator.locator("td").nth(2)).toHaveText("2 h");
  await expect(mixer.locator("td").nth(2)).toHaveText("3 h");
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!)
    .defaultTrackingEntries.filter((entry: { metricId: string }) => entry.metricId === "daily-machinery-usage")
    .map((entry: { id: string; values: { machineId: string } }) => [entry.values.machineId, entry.id]));
  expect(before).toHaveLength(2);

  await excavator.getByRole("button", { name: /Edit Excavator 01 usage/ }).click();
  dialog = page.getByRole("dialog", { name: "Edit usage" });
  await expect(dialog.getByRole("button", { name: "+ Add machine" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Save usage" })).toBeDisabled();
  const excavatorInput = dialog.getByRole("spinbutton", { name: "Excavator 01 usage" });
  await expect(excavatorInput).toHaveValue("2");
  await expect(excavatorInput).toBeFocused();
  await expect(dialog.getByRole("spinbutton", { name: "Concrete Mixer 01 usage" })).toHaveValue("3");
  await excavatorInput.fill("5");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(excavator.locator("td").nth(2)).toHaveText("5 h");
  await expect(mixer.locator("td").nth(2)).toHaveText("3 h");

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileMixer = table.locator(".compact-record-card").filter({ hasText: "Concrete Mixer 01" });
  await expect(mobileMixer.getByRole("button", { name: /Edit Concrete Mixer 01 usage/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await mobileMixer.getByRole("button", { name: /Edit Concrete Mixer 01 usage/ }).click();
  dialog = page.getByRole("dialog", { name: "Edit usage" });
  const mixerInput = dialog.getByRole("spinbutton", { name: "Concrete Mixer 01 usage" });
  await expect(mixerInput).toBeFocused();
  await mixerInput.fill("4");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(table.locator(".compact-record-card").filter({ hasText: "Excavator 01" })).toContainText("5 h");
  await expect(table.locator(".compact-record-card").filter({ hasText: "Concrete Mixer 01" })).toContainText("4 h");
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!)
    .defaultTrackingEntries.filter((entry: { metricId: string }) => entry.metricId === "daily-machinery-usage")
    .map((entry: { id: string; values: { machineId: string } }) => [entry.values.machineId, entry.id]));
  expect(after).toEqual(before);
});

test("the fleet form offers each active machine once and ignores one untouched blank row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: "Record usage" }).click();
  const dialog = page.getByRole("dialog", { name: "Record usage" });
  const addMachine = dialog.getByRole("button", { name: "+ Add machine" });
  const save = dialog.getByRole("button", { name: "Save usage" });
  await expect(save).toBeDisabled();
  await addMachine.click();
  await expect(dialog.locator(".machinery-usage-row")).toHaveCount(1);
  await expect(dialog.getByRole("combobox", { name: "Machine 1", exact: true })).toBeFocused();
  await dialog.getByRole("button", { name: "Remove machine" }).click();
  await expect(dialog.locator(".machinery-usage-row")).toHaveCount(0);
  await expect(save).toBeDisabled();
  await addMachine.click();
  await dialog.getByRole("combobox", { name: "Machine 1", exact: true }).selectOption({ label: "Excavator 01" });
  await dialog.getByRole("spinbutton", { name: "Excavator 01 usage" }).fill("2");
  await dialog.getByRole("combobox", { name: "Excavator 01 meter unit" }).selectOption("Hours");
  await addMachine.click();
  await expect(dialog.locator(".machinery-usage-row")).toHaveCount(2);
  await expect(dialog.getByRole("combobox", { name: "Machine 2", exact: true })).toBeFocused();
  await dialog.getByRole("combobox", { name: "Machine 2", exact: true }).selectOption({ label: "Concrete Mixer 01" });
  await dialog.getByRole("spinbutton", { name: "Concrete Mixer 01 usage" }).fill("3");
  await dialog.getByRole("combobox", { name: "Concrete Mixer 01 meter unit" }).selectOption("Hours");
  await expect(addMachine).toHaveCount(0);

  await dialog.locator(".machinery-usage-row").nth(1).getByRole("button", { name: "Remove machine" }).click();
  await expect(addMachine).toBeVisible();
  await addMachine.click();
  await dialog.getByRole("combobox", { name: "Machine 2", exact: true }).selectOption({ label: "Concrete Mixer 01" });
  await dialog.getByRole("spinbutton", { name: "Concrete Mixer 01 usage" }).fill("4");
  await dialog.getByRole("combobox", { name: "Concrete Mixer 01 meter unit" }).selectOption("Hours");
  await expect(addMachine).toHaveCount(0);
  await save.click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  const table = page.locator(".machinery-usage-records-table");
  await expect(table.locator(".compact-record-card").filter({ hasText: "Excavator 01" })).toContainText("2 h");
  await expect(table.locator(".compact-record-card").filter({ hasText: "Concrete Mixer 01" })).toContainText("4 h");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!)
    .defaultTrackingEntries.filter((entry: { metricId: string }) => entry.metricId === "daily-machinery-usage").length)).toBe(2);
});

test("saving a selected machine ignores an untouched extra picker", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: "Record usage" }).click();
  const dialog = page.getByRole("dialog", { name: "Record usage" });
  await dialog.getByRole("combobox", { name: "Machine 1", exact: true }).selectOption({ label: "Excavator 01" });
  await dialog.getByRole("spinbutton", { name: "Excavator 01 usage" }).fill("2");
  await dialog.getByRole("combobox", { name: "Excavator 01 meter unit" }).selectOption("Hours");
  await dialog.getByRole("button", { name: "+ Add machine" }).click();
  await expect(dialog.locator(".machinery-usage-row")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".machinery-usage-records-table tbody tr")).toHaveCount(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!)
    .defaultTrackingEntries.filter((entry: { metricId: string }) => entry.metricId === "daily-machinery-usage").length)).toBe(1);
});

test("a site with no active machines has no blank picker or enabled save", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    db.machines.forEach((machine: { status: string }) => { machine.status = "Inactive"; });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.reload();
  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: "Record usage" }).click();
  const dialog = page.getByRole("dialog", { name: "Record usage" });
  await expect(dialog.getByText("No active machines. Add machines in Machinery before recording usage.")).toBeVisible();
  await expect(dialog.locator(".machinery-usage-row")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "+ Add machine" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Save usage" })).toBeDisabled();
});
