import { expect, test, type Page } from "@playwright/test";
import { today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";
import { login } from "./helpers";

async function clearDemoUsage(page: Page) {
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    db.defaultTrackingEntries = db.defaultTrackingEntries.filter(row => row.metricId !== "daily-machinery-usage");
    localStorage.setItem(key, JSON.stringify(db));
  });
}

test("Machinery Usage actions open one machine or the daily sheet", async ({ page }, info) => {
  await login(page);
  await clearDemoUsage(page);
  await page.goto("/daily-machinery-usage");
  const toolbar = page.locator(".daily-machinery-page .register-toolbar");
  const one = toolbar.getByRole("button", { name: "Record one machine", exact: true });
  const multiple = toolbar.getByRole("button", { name: "Record multiple machines", exact: true });

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    for (const button of [one, multiple]) {
      await expect(button.locator("span")).toBeVisible();
      expect(await button.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await toolbar.screenshot({ path: info.outputPath(`usage-actions-${width}.png`) });
  }

  await one.click();
  const form = page.getByRole("dialog", { name: "Record usage", exact: true });
  await expect(form.getByLabel("Choose date", { exact: true })).toHaveValue(today());
  await expect(form.getByRole("combobox", { name: "Machine" })).toBeVisible();
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(form).toBeHidden();

  await multiple.click();
  const sheet = page.getByRole("dialog", { name: "Record daily machinery usage", exact: true });
  await expect(sheet.getByLabel("Choose date", { exact: true })).toHaveValue(today());
  await expect(sheet.getByRole("region", { name: "Batch records" }).locator(".daily-batch-row").nth(1)).toBeVisible();
  await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(sheet).toBeHidden();
});

test("two machines can be recorded on one date and editing one preserves the other", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await clearDemoUsage(page);
  await page.goto("/daily-machinery-usage");

  for (const [name, opening, closing] of [["Excavator 01", "1240", "1248"], ["Concrete Mixer 01", "680", "686"]]) {
    await page.getByRole("button", { name: /Record one machine/ }).click();
    const dialog = page.getByRole("dialog", { name: "Record usage" });
    await dialog.getByRole("combobox", { name: "Machine" }).selectOption({ label: name });
    await expect(dialog.getByRole("spinbutton", { name: "Opening meter (h)" })).toBeVisible();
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
  await page.getByRole("dialog", { name: /Machinery Usage/ }).getByRole("button", { name: "Edit record" }).click();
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
  await page.goto("/machinery");
  await page.getByRole("button", { name: "Add machine", exact: true }).click();
  const machine = page.getByRole("dialog", { name: "Add machine", exact: true });
  await machine.getByLabel("Machine name").fill("QA machine with unknown unit");
  await machine.getByLabel("Machine type").fill("Pump");
  await machine.getByRole("button", { name: "Save machine" }).click();
  await expect(machine).toBeHidden();
  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: /Record one machine/ }).click();
  const dialog = page.getByRole("dialog", { name: "Record usage" });
  await dialog.getByRole("combobox", { name: "Machine" }).selectOption({ label: "QA machine with unknown unit" });
  await expect(dialog.getByRole("combobox", { name: "Meter unit" })).toBeVisible();
  await dialog.getByRole("spinbutton", { name: /Opening meter/ }).fill("58");
  await dialog.getByRole("spinbutton", { name: /Closing meter/ }).fill("59");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog.getByRole("alert").filter({ hasText: /Choose Hours or Kilometres/ })).toBeVisible();
  await dialog.getByRole("combobox", { name: "Meter unit" }).selectOption("Hours");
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
  await page.getByRole("button", { name: /Record one machine/ }).click();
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

test("machinery batch keeps each machine's meter photos and calculates usage independently of gaps", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/machinery");
  for (const [name, type, unit] of [["QA batch excavator", "Excavator", "Hours"], ["QA batch truck", "Truck", "Kilometres"]]) {
    await page.locator(".machines-add-action").click();
    const machine = page.getByRole("dialog", { name: "Add machine" });
    await machine.getByLabel("Machine name").fill(name);
    await machine.getByLabel("Machine type").fill(type);
    await machine.getByLabel("Meter unit").selectOption(unit);
    await machine.getByRole("button", { name: "Save machine" }).click();
    await expect(machine).toBeHidden();
  }
  await page.goto("/daily-machinery-usage");

  await page.locator(".register-toolbar").getByRole("button", { name: "Record one machine", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Record usage" });
  const date = form.getByLabel("Choose date", { exact: true });
  const prior = new Date(`${await date.inputValue()}T12:00:00Z`);
  prior.setUTCDate(prior.getUTCDate() - 1);
  await date.fill(prior.toISOString().slice(0, 10));
  await form.getByRole("combobox", { name: "Machine" }).selectOption({ label: "QA batch excavator" });
  await form.getByRole("spinbutton", { name: /Opening meter/ }).fill("90");
  await form.getByRole("spinbutton", { name: /Closing meter/ }).fill("100");
  await form.getByRole("button", { name: "Save usage" }).click();
  await expect(form).toBeHidden();

  await page.getByRole("button", { name: "Record multiple machines" }).click();
  const batch = page.getByRole("dialog", { name: "Record daily machinery usage" });
  const [excavator, truck] = ["QA batch excavator", "QA batch truck"].map(name =>
    batch.locator(".daily-batch-row").filter({ hasText: name }));
  const opening = excavator.getByRole("spinbutton", { name: /Opening meter/ });
  await expect(opening).toHaveValue("");
  await excavator.getByRole("button", { name: "Use previous closing" }).click();
  await expect(opening).toHaveValue("100");
  await opening.fill("100.2");
  await expect(excavator.getByText(/Unreported usage/)).toHaveCount(0);
  await opening.fill("100.200001");
  await expect(excavator.getByText("Unreported usage: 0.200001 h")).toBeVisible();
  await excavator.getByRole("spinbutton", { name: /Closing meter/ }).fill("101.200001");
  await expect(excavator.getByText("Calculated usage · 1 h")).toBeVisible();
  await expect(truck.getByRole("button", { name: "Use previous closing" })).toHaveCount(0);
  await truck.getByRole("spinbutton", { name: /Opening meter/ }).fill("200");
  await truck.getByRole("spinbutton", { name: /Closing meter/ }).fill("205");

  await expect(batch.getByLabel("Opening meter photo", { exact: true })).toHaveCount(0);
  const photos = await page.evaluate(() => ["blue", "green"].map(color => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d")!;
    context.fillStyle = color;
    context.fillRect(0, 0, 32, 32);
    return canvas.toDataURL("image/png").split(",")[1];
  }));
  for (const [row, label, index] of [[excavator, "Closing meter photo", 0], [truck, "Closing meter photo", 1]] as const) {
    await row.locator("summary").filter({ hasText: label }).click();
    await row.getByLabel(label, { exact: true }).setInputFiles({ name: `meter-${index}.png`, mimeType: "image/png", buffer: Buffer.from(photos[index], "base64") });
    await expect(row.getByRole("img", { name: `${label} preview`, exact: true })).toBeVisible();
  }
  await batch.getByRole("button", { name: "Save 2 records" }).click();
  await expect(batch).toBeHidden();
  await page.reload();

  const rows = page.locator(".machinery-usage-records-table tbody tr");
  await rows.filter({ hasText: "QA batch excavator" }).filter({ hasText: "1 h" }).getByRole("button", { name: /View QA batch excavator/ }).click();
  const detail = page.getByRole("dialog", { name: /Machinery Usage/ });
  const detailsTable = detail.getByRole("table");
  await expect(detailsTable.getByText("Unreported usage: 0.200001 h")).toBeVisible();
  await expect(detailsTable.getByRole("button", { name: "Opening meter photo", exact: true })).toHaveCount(0);
  await detailsTable.getByRole("button", { name: "Closing meter photo", exact: true }).click();
  const photo = page.getByRole("dialog", { name: "Closing meter photo", exact: true });
  await expect(photo.getByRole("img")).toBeVisible();
  await photo.getByRole("button", { name: "Close", exact: true }).last().click();
  await detail.getByRole("button", { name: /Close/ }).last().click();
  await rows.filter({ hasText: "QA batch truck" }).getByRole("button", { name: /View QA batch truck/ }).click();
  await expect(detail.getByRole("button", { name: /Opening meter photo/ })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: /Closing meter photo/ })).toBeVisible();
});

test("a mobile usage row deletes only its own saved record and updates the summary", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "dark"));
  await clearDemoUsage(page);
  await page.goto("/daily-machinery-usage");
  let day = "";
  for (const [machine, closing] of [["Excavator 01", "10"], ["Concrete Mixer 01", "12"]]) {
    await page.getByRole("button", { name: "Record one machine", exact: true }).click();
    const form = page.getByRole("dialog", { name: "Record usage" });
    day = await form.getByLabel("Choose date", { exact: true }).inputValue();
    await form.getByRole("combobox", { name: "Machine" }).selectOption({ label: machine });
    const unit = form.getByRole("combobox", { name: "Meter unit" });
    if (await unit.count()) await unit.selectOption("Hours");
    await form.getByRole("spinbutton", { name: /Opening meter/ }).fill("5");
    await form.getByRole("spinbutton", { name: /Closing meter/ }).fill(closing);
    await form.getByRole("button", { name: "Save usage" }).click();
    await expect(form).toBeHidden();
  }
  await page.goto(`/daily-machinery-usage?viewDate=${day}`);
  const historical = page.getByRole("dialog", { name: /Machinery Usage ·/ });
  await expect(historical).toContainText("Concrete Mixer 01");
  await historical.getByRole("button", { name: "Delete usage for Excavator 01", exact: true }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toContainText("Delete usage for Excavator 01 on");
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await historical.locator(".machinery-usage-detail-footer").getByRole("button", { name: "Close" }).click();

  const register = page.locator(".machinery-usage-records-table");
  await expect(register.locator("tbody tr")).toHaveCount(2);
  await register.getByRole("button", { name: /^View Excavator 01 usage/ }).press("Enter");
  await expect(historical).not.toContainText("Concrete Mixer 01");
  await historical.getByRole("button", { name: "Delete record" }).click();
  await confirmation.getByRole("button", { name: "Delete record" }).click();
  await expect(historical).toBeHidden();
  await expect(register.locator("tbody tr")).toHaveCount(1);
  await expect(register).toContainText("7 h");
  await expect(page.locator(".record-table-frame > .pagination")).toContainText("1 record");
  await page.reload();
  await expect(register.locator("tbody tr")).toHaveCount(1);
  await page.goto("/tracking-groups/Machinery");
  const summary = page.getByRole("region", { name: "Machinery Usage", exact: true });
  await expect(summary).toContainText("7 h");
  await expect(summary).not.toContainText("Excavator 01");
});
