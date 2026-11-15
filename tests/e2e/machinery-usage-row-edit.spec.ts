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
  await expect(excavator.locator("td").nth(2)).toHaveText("2");
  await expect(mixer.locator("td").nth(2)).toHaveText("3");
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!)
    .defaultTrackingEntries.filter((entry: { metricId: string }) => entry.metricId === "daily-machinery-usage")
    .map((entry: { id: string; values: { machineId: string } }) => [entry.values.machineId, entry.id]));
  expect(before).toHaveLength(2);

  await excavator.getByRole("button", { name: /Edit Excavator 01 usage/ }).click();
  dialog = page.getByRole("dialog", { name: "Edit usage" });
  const excavatorInput = dialog.getByRole("spinbutton", { name: "Excavator 01 usage" });
  await expect(excavatorInput).toHaveValue("2");
  await expect(excavatorInput).toBeFocused();
  await expect(dialog.getByRole("spinbutton", { name: "Concrete Mixer 01 usage" })).toHaveValue("3");
  await excavatorInput.fill("5");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(excavator.locator("td").nth(2)).toHaveText("5");
  await expect(mixer.locator("td").nth(2)).toHaveText("3");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(mixer.getByRole("button", { name: /Edit Concrete Mixer 01 usage/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await mixer.getByRole("button", { name: /Edit Concrete Mixer 01 usage/ }).click();
  dialog = page.getByRole("dialog", { name: "Edit usage" });
  const mixerInput = dialog.getByRole("spinbutton", { name: "Concrete Mixer 01 usage" });
  await expect(mixerInput).toBeFocused();
  await mixerInput.fill("4");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(excavator.locator("td").nth(2)).toHaveText("5");
  await expect(mixer.locator("td").nth(2)).toHaveText("4");
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!)
    .defaultTrackingEntries.filter((entry: { metricId: string }) => entry.metricId === "daily-machinery-usage")
    .map((entry: { id: string; values: { machineId: string } }) => [entry.values.machineId, entry.id]));
  expect(after).toEqual(before);
});
