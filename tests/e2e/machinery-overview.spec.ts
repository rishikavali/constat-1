import { expect, test } from "@playwright/test";

async function chooseRange(page: import("@playwright/test").Page, label: string, preset: string) {
  await page.getByRole("button", { name: new RegExp(`${label} date range`) }).click();
  await page.getByRole("menuitem", { name: preset, exact: true }).click();
}

test("Machinery overview shows dated diesel and site machines with their recorded usage", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/machinery");
  await expect(page.getByRole("heading", { name: "Machines", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add machine" }).click();
  const machineDialog = page.getByRole("dialog", { name: "Add machine" });
  await machineDialog.getByLabel("Machine name").fill("QA water pump");
  await machineDialog.getByLabel("Machine type").fill("Pump");
  await machineDialog.getByLabel("Meter unit").selectOption("Hours");
  await machineDialog.getByRole("button", { name: "Save machine" }).click();
  await expect(machineDialog).toHaveCount(0);
  await page.getByRole("button", { name: "Add machine" }).click();
  const tipperDialog = page.getByRole("dialog", { name: "Add machine" });
  await tipperDialog.getByLabel("Machine name").fill("QA tipper");
  await tipperDialog.getByLabel("Machine type").fill("Tipper");
  await tipperDialog.getByLabel("Meter unit").selectOption("Kilometres");
  await tipperDialog.getByRole("button", { name: "Save machine" }).click();
  await expect(tipperDialog).toHaveCount(0);
  await expect(page.locator(".machinery-records-table thead")).toContainText("Meter unit");
  await expect(page.locator(".machinery-records-table")).toContainText("QA water pump");
  await expect(page.locator(".machinery-records-table")).toContainText("QA tipper");
  await page.screenshot({ path: "/private/tmp/constat-machines-desktop.png", fullPage: true });

  await page.goto("/daily-machinery-usage");
  await expect(page.getByText("No machinery usage yet.")).toBeVisible();
  for (const [name, opening, closing, unit] of [
    ["Excavator 01", "1240", "1240", "Hours"],
    ["Concrete Mixer 01", "680", "698.5", "Hours"],
    ["QA tipper", "12560", "12572", "Kilometres"],
  ]) {
    await page.getByRole("button", { name: "Record usage" }).click();
    const usage = page.getByRole("dialog", { name: "Record usage" });
    await usage.getByRole("combobox", { name: "Machine" }).selectOption({ label: name });
    if (await usage.getByRole("combobox", { name: "Meter unit" }).count())
      await usage.getByRole("combobox", { name: "Meter unit" }).selectOption(unit);
    await usage.getByRole("spinbutton", { name: /Opening meter/ }).fill(opening);
    await usage.getByRole("spinbutton", { name: /Closing meter/ }).fill(closing);
    await usage.getByRole("button", { name: "Save usage" }).click();
    await expect(usage).toHaveCount(0);
  }
  await expect(page.locator(".machinery-usage-records-table")).toContainText("18.5 h");
  await expect(page.locator(".machinery-usage-records-table")).toContainText("12 km");
  await page.getByRole("button", { name: "Record usage" }).click();
  const earlierUsage = page.getByRole("dialog", { name: "Record usage" });
  const today = await earlierUsage.getByLabel("Date").inputValue();
  const yesterday = new Date(`${today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  await earlierUsage.getByLabel("Date").fill(yesterday.toISOString().slice(0, 10));
  await earlierUsage.getByRole("combobox", { name: "Machine" }).selectOption({ label: "QA water pump" });
  await earlierUsage.getByRole("spinbutton", { name: /Opening meter/ }).fill("56");
  await earlierUsage.getByRole("spinbutton", { name: /Closing meter/ }).fill("61");
  await earlierUsage.getByRole("button", { name: "Save usage" }).click();
  await expect(earlierUsage).toHaveCount(0);
  await chooseRange(page, "Machinery Usage", "7 days");
  await expect(page.locator(".machinery-usage-records-table")).toContainText("QA water pump");
  const tipperId = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!).machines.find((machine: { name: string }) => machine.name === "QA tipper").id);
  await page.goto(`/daily-machinery-usage?machineId=${tipperId}`);
  await expect(page.locator(".machinery-usage-records-table")).not.toContainText("Concrete Mixer 01");
  await page.getByRole("button", { name: "Clear machine filter" }).click();
  await page.screenshot({ path: "/private/tmp/constat-machinery-usage-desktop.png", fullPage: true });

  await page.goto("/tracking-groups/Machinery");
  const table = page.getByRole("region", { name: "Machinery Usage" }).getByRole("table");
  await expect(page.getByRole("heading", { name: "Diesel Log", exact: true })).toBeVisible();
  await expect(page.locator(".machinery-overview-diesel-totals")).toContainText("Total litres");
  await expect(page.locator(".machinery-overview-diesel-totals")).toContainText("Total cost");
  await expect(page.locator(".machinery-overview-diesel-totals")).toContainText("616 L");
  await expect(table.getByRole("row").filter({ hasText: "Excavator 01" }).getByRole("cell").first()).toHaveText(/0\s*h/);
  await expect(table.getByRole("row").filter({ hasText: "Concrete Mixer 01" }).getByRole("cell").first()).toHaveText(/18\.5\s*h/);
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" }).getByRole("cell").first()).toHaveText(/5\s*h/);
  await expect(table.getByRole("row").filter({ hasText: "QA tipper" }).getByRole("cell").first()).toHaveText(/12\s*km/);
  await expect(page.getByRole("button", { name: /Machinery date range: 7 days/ })).toBeVisible();
  await chooseRange(page, "Machinery", "Custom");
  const custom = page.getByRole("dialog", { name: "Custom date range" });
  const selectedDay = await page.evaluate(() => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  await custom.getByLabel("From").fill(selectedDay);
  await custom.getByLabel("To").fill(selectedDay);
  await custom.getByRole("button", { name: "Apply" }).click();
  await expect(page.locator(".machinery-overview-diesel-totals")).toContainText("112 L");
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" })).toHaveCount(0);
  await chooseRange(page, "Machinery", "7 days");
  await page.screenshot({ path: "/private/tmp/constat-machinery-overview-desktop.png", fullPage: true });
  await page.reload();
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" })).toBeVisible();
  await page.getByRole("link", { name: "Diesel Log", exact: true }).click();
  await expect(page).toHaveURL(/\/diesel\?period=7\+days$/);
  await expect(page.getByRole("button", { name: /Diesel Log date range: 7 days/ })).toBeVisible();
  await expect(page.locator(".diesel-record-table thead")).toContainText("Amount");
  await expect(page.locator(".diesel-record-table thead")).not.toContainText("Meter photo");
  await expect(page.getByText("Diesel by machine")).toHaveCount(0);
  const excavatorId = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!).machines.find((machine: { name: string }) => machine.name === "Excavator 01").id);
  await page.goto(`/diesel?machineId=${excavatorId}`);
  await expect(page.locator(".diesel-record-table tbody tr")).toHaveCount(7);
  await page.getByRole("button", { name: "Clear machine filter" }).click();
  await page.locator(".diesel-record-table tbody tr").first().getByRole("button", { name: /View/ }).click();
  await expect(page.getByRole("dialog", { name: "Record details" })).toContainText(/meter reading/i);
  await page.getByRole("dialog", { name: "Record details" }).getByRole("button", { name: "Close" }).click();
  await page.screenshot({ path: "/private/tmp/constat-diesel-log-desktop.png", fullPage: true });
  await page.goto("/tracking-groups/Machinery");
  await page.getByRole("link", { name: "Machinery Usage", exact: true }).click();
  await expect(page).toHaveURL(/\/daily-machinery-usage\?period=7\+days$/);

  await page.goto("/tracking-groups/Machinery");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table.getByRole("row").filter({ hasText: "Concrete Mixer 01" }).getByRole("cell").first()).toHaveText(/18\.5\s*h/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/private/tmp/constat-machinery-overview-mobile.png", fullPage: true });
  for (const [route, name] of [["/machinery", "machines"], ["/diesel", "diesel-log"], ["/daily-machinery-usage", "machinery-usage"]]) {
    await page.goto(route);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/private/tmp/constat-${name}-mobile.png`, fullPage: true });
  }
  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "dark"));
  await page.goto("/tracking-groups/Machinery");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({ path: "/private/tmp/constat-machinery-overview-mobile-dark.png", fullPage: true });
  for (const [route, name] of [["/machinery", "machines"], ["/diesel", "diesel-log"], ["/daily-machinery-usage", "machinery-usage"]]) {
    await page.goto(route);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/private/tmp/constat-${name}-mobile-dark.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [route, name] of [["/tracking-groups/Machinery", "machinery-overview"], ["/machinery", "machines"], ["/diesel", "diesel-log"], ["/daily-machinery-usage", "machinery-usage"]]) {
    await page.goto(route);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/private/tmp/constat-${name}-desktop-dark.png`, fullPage: true });
  }
});
