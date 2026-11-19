import { expect, test } from "@playwright/test";

test("Machinery overview shows dated diesel and site machines with their recorded usage", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/machinery");
  await expect(page.getByRole("heading", { name: "Machines", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add machine" }).click();
  const machineDialog = page.getByRole("dialog", { name: "Add Machine" });
  await machineDialog.getByLabel("Machine name").fill("QA water pump");
  await machineDialog.getByLabel("Machine type").fill("Pump");
  await machineDialog.getByLabel("Meter unit").selectOption("Hours");
  await machineDialog.getByRole("button", { name: "Save record" }).click();
  await expect(machineDialog).toHaveCount(0);
  await page.getByRole("button", { name: "Add machine" }).click();
  const tipperDialog = page.getByRole("dialog", { name: "Add Machine" });
  await tipperDialog.getByLabel("Machine name").fill("QA tipper");
  await tipperDialog.getByLabel("Machine type").fill("Tipper");
  await tipperDialog.getByLabel("Meter unit").selectOption("Kilometres");
  await tipperDialog.getByRole("button", { name: "Save record" }).click();
  await expect(tipperDialog).toHaveCount(0);
  await expect(page.locator(".machinery-records-table thead")).toContainText("Meter unit");
  await expect(page.locator(".machinery-records-table")).toContainText("QA water pump");
  await expect(page.locator(".machinery-records-table")).toContainText("QA tipper");
  await page.screenshot({ path: "/private/tmp/constat-machines-desktop.png", fullPage: true });

  await page.goto("/daily-machinery-usage");
  await expect(page.getByText("No machinery usage yet.")).toBeVisible();
  await page.getByRole("button", { name: "Record usage" }).click();
  const usage = page.getByRole("dialog", { name: "Record usage" });
  await usage.getByRole("combobox", { name: "Machine 1", exact: true }).selectOption({ label: "Excavator 01" });
  await usage.getByRole("spinbutton", { name: "Excavator 01 usage" }).fill("0");
  await usage.getByRole("combobox", { name: "Excavator 01 meter unit" }).selectOption("Hours");
  await usage.getByRole("button", { name: "+ Add machine" }).click();
  await usage.getByRole("combobox", { name: "Machine 2", exact: true }).selectOption({ label: "Concrete Mixer 01" });
  await usage.getByRole("spinbutton", { name: "Concrete Mixer 01 usage" }).fill("18.5");
  await usage.getByRole("combobox", { name: "Concrete Mixer 01 meter unit" }).selectOption("Hours");
  await usage.getByRole("button", { name: "+ Add machine" }).click();
  await usage.getByRole("combobox", { name: "Machine 3", exact: true }).selectOption({ label: "QA tipper" });
  await usage.getByRole("spinbutton", { name: "QA tipper usage" }).fill("12");
  await usage.getByRole("button", { name: "Save usage" }).click();
  await expect(usage).toHaveCount(0);
  await expect(page.locator(".machinery-usage-records-table")).toContainText("18.5 h");
  await expect(page.locator(".machinery-usage-records-table")).toContainText("12 km");
  await page.getByRole("button", { name: "Record usage" }).click();
  const earlierUsage = page.getByRole("dialog", { name: "Record usage" });
  const today = await earlierUsage.getByLabel("Date").inputValue();
  const yesterday = new Date(`${today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  await earlierUsage.getByLabel("Date").fill(yesterday.toISOString().slice(0, 10));
  await earlierUsage.getByRole("combobox", { name: "Machine 1", exact: true }).selectOption({ label: "QA water pump" });
  await earlierUsage.getByRole("spinbutton", { name: "QA water pump usage" }).fill("5");
  await earlierUsage.getByRole("button", { name: "Save usage" }).click();
  await expect(earlierUsage).toHaveCount(0);
  await page.getByRole("combobox", { name: "Date range" }).selectOption("7 days");
  await expect(page.locator(".machinery-usage-records-table")).toContainText("QA water pump");
  await page.getByRole("combobox", { name: "Filter machine" }).selectOption({ label: "QA tipper" });
  await expect(page.locator(".machinery-usage-records-table")).not.toContainText("Concrete Mixer 01");
  await page.getByRole("combobox", { name: "Filter machine" }).selectOption("");
  await page.screenshot({ path: "/private/tmp/constat-machinery-usage-desktop.png", fullPage: true });

  await page.goto("/tracking-groups/Machinery");
  const table = page.getByRole("table", { name: "" });
  await expect(page.getByRole("heading", { name: "Diesel", exact: true })).toBeVisible();
  await expect(page.getByText("Diesel filled")).toBeVisible();
  await expect(page.getByText("Fuel cost")).toBeVisible();
  await expect(page.locator(".machinery-overview-diesel-strip")).toContainText("616 L");
  await expect(table.getByRole("row").filter({ hasText: "Excavator 01" })).toContainText("0 h");
  await expect(table.getByRole("row").filter({ hasText: "Concrete Mixer 01" })).toContainText("18.5 h");
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" })).toContainText("5 h");
  await expect(table.getByRole("row").filter({ hasText: "QA tipper" })).toContainText("12 km");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("7 days");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("Today");
  await expect(page.locator(".machinery-overview-diesel-strip")).toContainText("112 L");
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" })).toContainText("No usage recorded");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("7 days");
  await page.screenshot({ path: "/private/tmp/constat-machinery-overview-desktop.png", fullPage: true });
  await page.reload();
  await expect(table.getByRole("row").filter({ hasText: "QA water pump" })).toBeVisible();
  await page.getByRole("link", { name: /View Diesel Log/ }).click();
  await expect(page).toHaveURL(/\/diesel$/);
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("7 days");
  await expect(page.locator(".diesel-record-table thead")).toContainText("Amount (₹)");
  await expect(page.locator(".diesel-record-table thead")).not.toContainText("Meter photo");
  await expect(page.getByText("Diesel by machine")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Filter machine" }).selectOption({ label: "Excavator 01" });
  await expect(page.locator(".diesel-record-table tbody tr")).toHaveCount(7);
  await page.getByRole("combobox", { name: "Filter machine" }).selectOption("");
  await page.locator(".diesel-record-table tbody tr").first().getByRole("button", { name: /View/ }).click();
  await expect(page.getByRole("dialog", { name: "Record details" })).toContainText(/meter reading/i);
  await page.getByRole("dialog", { name: "Record details" }).getByRole("button", { name: "Close" }).click();
  await page.screenshot({ path: "/private/tmp/constat-diesel-log-desktop.png", fullPage: true });
  await page.goBack();
  await page.getByRole("link", { name: /View usage records/ }).click();
  await expect(page).toHaveURL(/\/daily-machinery-usage$/);

  await page.goto("/tracking-groups/Machinery");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table.getByRole("row").filter({ hasText: "Concrete Mixer 01" })).toContainText("18.5 h");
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
