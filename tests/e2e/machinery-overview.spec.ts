import { expect, test, type Page } from "@playwright/test";
import type { Database } from "../../src/lib/models";

async function chooseRange(page: Page, label: string, preset: string) {
  await page.getByRole("button", { name: new RegExp(`${label} date range`) }).click();
  await page.getByRole("menuitem", { name: preset, exact: true }).click();
}

async function registerTypography(page: Page) {
  const register = page.locator(".machinery-register");
  await expect(register.locator("tbody td").first()).toBeVisible();
  return register.evaluate(element => {
    const selectors = {
      title: ".page-heading h1",
      description: ".page-heading p",
      period: ".dashboard-standing-filter-trigger",
      search: ".register-toolbar-search input",
      recordAction: ".register-toolbar-actions > button",
      heading: "thead th",
      row: "tbody td",
      machineName: "tbody .machine-name-column",
      count: ".record-table-frame > .pagination > span",
    };
    return Object.fromEntries(Object.entries(selectors).map(([role, selector]) => {
      const { fontFamily, fontSize, fontWeight, lineHeight } = getComputedStyle(element.querySelector(selector)!);
      return [role, { fontFamily, fontSize, fontWeight, lineHeight }];
    }));
  });
}

test("Machinery overview shows dated diesel and site machines with their recorded usage", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    db.defaultTrackingEntries = db.defaultTrackingEntries.filter(row => row.metricId !== "daily-machinery-usage");
    localStorage.setItem(key, JSON.stringify(db));
  });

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
  const machinesTypography = await registerTypography(page);
  await page.screenshot({ path: "/private/tmp/constat-machines-desktop.png", fullPage: true });

  await page.goto("/daily-machinery-usage");
  await expect(page.getByRole("heading", { name: "No entries yet." })).toBeVisible();
  for (const [name, opening, closing, unit] of [
    ["Excavator 01", "1240", "1240", "Hours"],
    ["Concrete Mixer 01", "680", "698.5", "Hours"],
    ["QA tipper", "12560", "12572", "Kilometres"],
  ]) {
    await page.getByRole("button", { name: "Record one machine" }).click();
    const usage = page.getByRole("dialog", { name: "Record usage" });
    await usage.getByRole("combobox", { name: "Machine" }).selectOption({ label: name });
    if (await usage.getByRole("combobox", { name: "Meter unit" }).count())
      await usage.getByRole("combobox", { name: "Meter unit" }).selectOption(unit);
    await usage.getByRole("spinbutton", { name: /Opening meter/ }).fill(opening);
    await usage.getByRole("spinbutton", { name: /Closing meter/ }).fill(closing);
    await usage.getByRole("button", { name: "Save usage" }).click();
    await expect(usage).toHaveCount(0);
  }
  await expect(page.locator(".machinery-usage-records-table thead th")).toHaveText([
    "Sl. No.", "Date", "Machine", "Machine type", "Opening meter", "Closing meter", "Usage",
  ]);
  await expect(page.locator(".machinery-usage-records-table")).toContainText("18.5 h");
  await expect(page.locator(".machinery-usage-records-table")).toContainText("12 km");
  expect(await registerTypography(page)).toEqual(machinesTypography);
  await page.getByRole("button", { name: "Record one machine" }).click();
  const earlierUsage = page.getByRole("dialog", { name: "Record usage" });
  const date = earlierUsage.getByLabel("Choose date", { exact: true });
  const today = await date.inputValue();
  const yesterday = new Date(`${today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  await date.fill(yesterday.toISOString().slice(0, 10));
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
  await expect(page.locator(".machinery-usage-records-table tbody td:first-child")).toHaveText("1");
  await page.getByRole("button", { name: "Clear machine filter" }).click();
  await expect(page.getByRole("button", { name: "Clear machine filter" })).toHaveCount(0);
  await page.screenshot({ path: "/private/tmp/constat-machinery-usage-desktop.png", fullPage: true });

  await page.goto("/tracking-groups/Machinery");
  const usageSection = page.getByRole("region", { name: "Machinery Usage" });
  const table = usageSection.getByRole("table");
  const diesel = page.getByRole("region", { name: "Diesel Log" }).getByRole("table");
  await expect(page.getByRole("heading", { name: "Diesel Log", exact: true })).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveText(["Sl. No.", "Machine", "Machine type", "Total usage"]);
  await expect(diesel.getByRole("columnheader")).toHaveText(["Sl. No.", "Machine", "Machine type", "Total litres", "Total cost"]);
  await expect(table.locator("tbody td:first-child")).toHaveText(["1", "2", "3", "4"]);
  await expect(diesel.locator("tbody td:first-child")).toHaveText(["1", "2", "3"]);
  await expect(page.locator(".machinery-overview-diesel-totals")).toContainText("Total litres");
  await expect(page.locator(".machinery-overview-diesel-totals")).toContainText("Total cost");
  await expect(page.locator(".machinery-overview-diesel-totals")).toContainText("631 L");
  await expect(table.getByRole("row").filter({ hasText: "Excavator 01" }).locator("td").last()).toHaveText("0 h");
  await expect(table.getByRole("row").filter({ hasText: "Concrete Mixer 01" }).locator("td").last()).toHaveText("18.5 h");
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" }).locator("td").last()).toHaveText("5 h");
  await expect(table.getByRole("row").filter({ hasText: "QA tipper" }).locator("td").last()).toHaveText("12 km");
  await expect(usageSection.locator(".summary-figures .summary-measure")).toHaveText(["23.5 h", "12 km", "4"]);
  await expect(page.getByRole("button", { name: /Machinery date range: 7 days/ })).toBeVisible();
  await chooseRange(page, "Machinery", "Custom");
  const custom = page.getByRole("dialog", { name: "Custom date range" });
  const selectedDay = await page.evaluate(() => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  await custom.getByLabel("From", { exact: true }).fill(selectedDay);
  await custom.getByLabel("To", { exact: true }).fill(selectedDay);
  await custom.getByRole("button", { name: "Apply" }).click();
  await expect(page.locator(".machinery-overview-diesel-totals")).toContainText("112 L");
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" })).toHaveCount(0);
  await expect(table.locator("tbody td:first-child")).toHaveText(["1", "2", "3"]);
  await chooseRange(page, "Machinery", "7 days");
  await page.screenshot({ path: "/private/tmp/constat-machinery-overview-desktop.png", fullPage: true });
  await page.reload();
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" })).toBeVisible();
  await page.getByRole("link", { name: "Diesel Log", exact: true }).click();
  await expect(page).toHaveURL(/\/diesel\?period=7\+days(?:&reportSite=project-demo)?$/);
  await expect(page.getByRole("button", { name: /Diesel Log date range: 7 days/ })).toBeVisible();
  await expect(page.locator(".diesel-record-table thead th")).toHaveText([
    "Sl. No.", "Date", "Machine", "Machine type", "Quantity", "Amount",
  ]);
  expect(await registerTypography(page)).toEqual(machinesTypography);
  await expect(page.getByText("Diesel by machine")).toHaveCount(0);
  const excavatorId = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!).machines.find((machine: { name: string }) => machine.name === "Excavator 01").id);
  await page.goBack();
  await diesel.getByRole("link", { name: "Excavator 01", exact: true }).click();
  await expect(page).toHaveURL(`/diesel?machineId=${excavatorId}&period=7+days&reportSite=project-demo`);
  await expect(page.locator(".diesel-record-table tbody tr")).toHaveCount(7);
  await page.getByRole("button", { name: "Clear machine filter" }).click();
  await expect(page).toHaveURL(/\/diesel\?period=7\+days(?:&reportSite=project-demo)?$/);
  await expect(page.getByRole("button", { name: "Clear machine filter" })).toHaveCount(0);
  await expect(page.locator(".diesel-record-table tbody")).toContainText("Concrete Mixer 01");
  await page.locator(".diesel-record-table tbody tr").first().getByRole("button", { name: /View/ }).click();
  const dieselDetails = page.getByRole("dialog", { name: /Diesel entry ·/ });
  await expect(dieselDetails).toContainText(/meter reading/i);
  await dieselDetails.locator(".record-view-actions").getByRole("button", { name: "Close" }).click();
  await expect(dieselDetails).toHaveCount(0);
  await page.screenshot({ path: "/private/tmp/constat-diesel-log-desktop.png", fullPage: true });
  await page.goto("/tracking-groups/Machinery");
  await page.getByRole("link", { name: "Machinery Usage", exact: true }).click();
  await expect(page).toHaveURL(/\/daily-machinery-usage\?period=7\+days&reportSite=project-demo$/);
  expect(await registerTypography(page)).toEqual(machinesTypography);
  await page.goBack();
  await table.getByRole("link", { name: "QA tipper", exact: true }).click();
  await expect(page).toHaveURL(`/daily-machinery-usage?machineId=${tipperId}&period=7+days&reportSite=project-demo`);
  await expect(page.locator(".machinery-usage-records-table tbody tr")).toHaveCount(1);

  await page.goto("/tracking-groups/Machinery");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table.getByRole("row").filter({ hasText: "Concrete Mixer 01" }).locator("td").last()).toHaveText("18.5 h");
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
