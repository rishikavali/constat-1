import { expect, test } from "@playwright/test";

test("two machines can be recorded on one date and editing one preserves the other", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/daily-machinery-usage");

  for (const [name, opening, closing] of [["Excavator 01", "1240", "1248"], ["Concrete Mixer 01", "680", "686"]]) {
    await page.getByRole("button", { name: /Record usage/ }).click();
    const dialog = page.getByRole("dialog", { name: "Record usage" });
    await dialog.getByRole("combobox", { name: "Machine" }).selectOption({ label: name });
    await dialog.getByRole("combobox", { name: "Meter unit" }).selectOption("Hours");
    await dialog.getByRole("spinbutton", { name: /Opening meter/ }).fill(opening);
    await dialog.getByRole("spinbutton", { name: /Closing meter/ }).fill(closing);
    await expect(dialog.locator(".machinery-form-result output")).toHaveText(`${Number(closing) - Number(opening)} h`);
    await dialog.getByRole("button", { name: "Save usage" }).click();
    await expect(dialog).toHaveCount(0);
  }

  const idsBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!)
    .defaultTrackingEntries.filter((row: { metricId: string }) => row.metricId === "daily-machinery-usage")
    .map((row: { id: string; values: { machineId: string } }) => [row.values.machineId, row.id]));
  expect(idsBefore).toHaveLength(2);

  const mixer = page.locator(".machinery-usage-records-table tbody tr").filter({ hasText: "Concrete Mixer 01" });
  await mixer.getByRole("button", { name: /View Concrete Mixer 01 usage/ }).click();
  await page.getByRole("dialog", { name: /Machinery Usage/ }).getByRole("button", { name: "Edit usage" }).click();
  const edit = page.getByRole("dialog", { name: "Edit usage" });
  await expect(edit.getByRole("combobox", { name: "Machine" })).toHaveValue(idsBefore[1][0]);
  await edit.getByRole("spinbutton", { name: /Closing meter/ }).fill("688");
  await expect(edit.locator(".machinery-form-result output")).toHaveText("8 h");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await page.reload();

  const rows = page.locator(".machinery-usage-records-table tbody tr");
  await expect(rows.filter({ hasText: "Excavator 01" })).toContainText("8 h");
  await expect(rows.filter({ hasText: "Concrete Mixer 01" })).toContainText("8 h");
  const idsAfter = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!)
    .defaultTrackingEntries.filter((row: { metricId: string }) => row.metricId === "daily-machinery-usage")
    .map((row: { id: string; values: { machineId: string } }) => [row.values.machineId, row.id]));
  expect(idsAfter).toEqual(idsBefore);
});

test("negative usage is rejected and unknown units require an explicit choice", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: /Record usage/ }).click();
  const dialog = page.getByRole("dialog", { name: "Record usage" });
  await dialog.getByRole("combobox", { name: "Machine" }).selectOption({ label: "Excavator 01" });
  await expect(dialog.getByRole("combobox", { name: "Meter unit" })).toBeVisible();
  await dialog.getByRole("combobox", { name: "Meter unit" }).selectOption("Hours");
  await dialog.getByRole("spinbutton", { name: /Opening meter/ }).fill("58");
  await dialog.getByRole("spinbutton", { name: /Closing meter/ }).fill("56");
  await expect(dialog.getByText(/Closing meter must be greater/)).toBeVisible();
  await expect(dialog.locator(".machinery-form-result output")).toHaveText("—");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("spinbutton", { name: /Closing meter/ }).fill("58.25");
  await expect(dialog.locator(".machinery-form-result output")).toHaveText("0.25 h");
});

test("configured kilometres carry into the compact mobile usage form", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/machinery");
  await page.getByRole("button", { name: "Add machine" }).click();
  const machine = page.getByRole("dialog", { name: "Add machine" });
  await machine.getByRole("textbox", { name: /Machine name/ }).fill("QA tipper");
  await machine.getByRole("textbox", { name: /Machine type/ }).fill("Tipper");
  await machine.getByRole("combobox", { name: /Meter unit/ }).selectOption("Kilometres");
  await machine.getByRole("button", { name: "Save machine" }).click();
  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: /Record usage/ }).click();
  const usage = page.getByRole("dialog", { name: "Record usage" });
  await usage.getByRole("combobox", { name: "Machine" }).selectOption({ label: "QA tipper" });
  await expect(usage.getByRole("combobox", { name: "Meter unit" })).toHaveCount(0);
  await usage.getByRole("spinbutton", { name: "Opening meter (km)" }).fill("12560");
  await usage.getByRole("spinbutton", { name: "Closing meter (km)" }).fill("12602.5");
  await expect(usage.locator(".machinery-form-result output")).toHaveText("42.5 km");
  await usage.getByRole("button", { name: "Save usage" }).click();
  await page.reload();
  await expect(page.locator(".machinery-usage-records-table")).toContainText("42.5 km");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
