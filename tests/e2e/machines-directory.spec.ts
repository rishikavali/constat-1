import { expect, test } from "@playwright/test";

test("Machines directory keeps management in details and remains readable on phones", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/machinery");

  await expect(page.getByRole("heading", { name: "Machines", exact: true })).toBeVisible();
  await expect(page.locator(".desktop-breadcrumb")).toContainText(["Workspace", "Machinery", "Machines"]);
  await expect(page.getByRole("combobox", { name: "Filter type" })).toHaveCount(0);
  await expect(page.locator(".machinery-records-table thead tr th")).toHaveText([
    "Machine", "Identification", "Meter unit", "Status", "",
  ]);
  await expect(page.locator(".machinery-records-table tbody strong")).toHaveCount(0);
  await expect(page.locator(".machinery-records-table tbody .machine-status-badge > span").first()).toBeHidden();
  await expect(page.locator(".machinery-records-table tbody tr").first().getByRole("button", { name: /^View / })).toBeVisible();
  await expect(page.locator(".machinery-records-table tbody tr").first().getByRole("button", { name: /^Actions for / })).toHaveCount(0);
  const styles = await page.evaluate(() => {
    const style = (selector: string) => {
      const element = document.querySelector(selector)!;
      const computed = getComputedStyle(element);
      return { font: computed.fontFamily, size: computed.fontSize, weight: computed.fontWeight,
        height: Math.round(element.getBoundingClientRect().height), background: computed.backgroundColor };
    };
    return {
      title: style(".machines-page h1"), subtitle: style(".machines-page .page-heading p"),
      search: style(".machines-page .machines-search input"), add: style(".machines-add-action"),
      heading: style(".machinery-records-table th"), cell: style(".machinery-records-table td"),
      badge: style(".machine-status-badge"), view: style(".machine-view-column .btn"),
      count: style(".machines-page .table-external-pagination"), footer: style("main .page-footer"),
      columnWidths: [...document.querySelectorAll(".machinery-records-table thead th")].map((element) => Math.round(element.getBoundingClientRect().width)),
    };
  });
  expect(styles.title).toMatchObject({ size: "24px", weight: "600", height: 32 });
  expect(styles.subtitle).toMatchObject({ size: "14px", weight: "400" });
  expect(styles.search).toMatchObject({ size: "14px", weight: "400" });
  expect(styles.add).toMatchObject({ size: "13px", weight: "500", height: 38 });
  expect(styles.heading).toMatchObject({ size: "13px", weight: "500" });
  expect(styles.cell).toMatchObject({ size: "14px", weight: "400", height: 48 });
  expect(styles.badge).toMatchObject({ size: "12px", weight: "400", height: 22, background: "rgb(255, 255, 255)" });
  expect(styles.view).toMatchObject({ size: "13px", weight: "500", height: 30, background: "rgb(255, 255, 255)" });
  expect(styles.count).toMatchObject({ size: "12px", weight: "400" });
  expect(styles.footer.size).toBe("11px");
  expect([styles.title, styles.search, styles.add, styles.heading, styles.cell, styles.badge, styles.view].every((value) => value.font === styles.title.font)).toBe(true);
  expect(Math.max(...styles.columnWidths) - Math.min(...styles.columnWidths)).toBeLessThanOrEqual(1);

  const longName = "Long named hydraulic excavator used for the north pier foundation";
  await page.getByRole("button", { name: "Add machine" }).click();
  const add = page.getByRole("dialog", { name: "Add Machine" });
  await add.getByLabel("Machine name").fill(longName);
  await add.getByLabel("Machine type").fill("Excavator");
  await add.getByLabel("Registration / identification").fill("QA-EX-42");
  await add.getByLabel("Meter unit").selectOption("Hours");
  await add.getByRole("button", { name: "Save machine" }).click();
  await expect(add).toHaveCount(0);
  await page.reload();
  const row = page.locator(".machinery-records-table tbody tr").filter({ hasText: longName });
  await expect(row).toContainText("QA-EX-42");
  await expect(row).toContainText("Hours");
  await expect(page.locator(".machines-page .table-external-pagination")).toContainText("machines");
  await expect(page.locator(".machinery-records-table .pagination")).toHaveCount(0);
  const originalCreatedAt = await page.evaluate((name) => JSON.parse(localStorage.getItem("constat.database.v1")!).machines.find((machine: { name: string }) => machine.name === name).createdAt as string, longName);
  await page.getByRole("button", { name: "Expand Machinery" }).click();
  await expect(page.getByRole("link", { name: "Machines", exact: true })).toHaveAttribute("aria-current", "page");
  await expect.poll(() => page.getByRole("link", { name: "Machines", exact: true }).evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(0, 0, 0)");
  await expect.poll(() => page.getByRole("link", { name: "Machines", exact: true }).evaluate((element) => getComputedStyle(element.closest(".nav-group-content")!).opacity)).toBe("1");
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-desktop.png", fullPage: true });

  await row.getByRole("button", { name: `View ${longName}` }).click();
  const details = page.getByRole("dialog", { name: "Record details" });
  await expect(details).toContainText("QA-EX-42");
  await expect(details.getByRole("button", { name: "Edit machine" })).toBeVisible();
  await details.getByRole("button", { name: "Edit machine" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Machine" });
  await edit.getByLabel("Registration / identification").fill("QA-EX-43");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await page.reload();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toContainText("QA-EX-43");
  expect(await page.evaluate((name) => JSON.parse(localStorage.getItem("constat.database.v1")!).machines.find((machine: { name: string }) => machine.name === name).createdAt as string, longName)).toBe(originalCreatedAt);

  const addedDay = new Date(originalCreatedAt).toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
  const previousDay = new Date(`${addedDay}T00:00:00Z`);
  previousDay.setUTCDate(previousDay.getUTCDate() - 1);
  await page.getByRole("button", { name: /Machines date range/ }).click();
  await page.getByRole("menuitem", { name: "Custom" }).click();
  const custom = page.getByRole("dialog", { name: "Custom date range" });
  await custom.getByRole("textbox", { name: "From" }).fill(previousDay.toISOString().slice(0, 10));
  await custom.getByRole("textbox", { name: "To" }).fill(previousDay.toISOString().slice(0, 10));
  await custom.getByRole("button", { name: "Apply" }).click();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toHaveCount(0);
  await page.getByRole("button", { name: /Machines date range/ }).click();
  await page.getByRole("menuitem", { name: "All time" }).click();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toBeVisible();

  await page.getByPlaceholder("Search machines…").fill("no-such-machine");
  await expect(page.getByText("No matching records")).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName }).getByRole("button", { name: `View ${longName}` })).toBeVisible();
  expect(await page.locator(".machinery-records-table .table-scroll").evaluate((element) => {
    const table = element.querySelector("table")!;
    return element.scrollWidth > element.clientWidth && table.getBoundingClientRect().width > element.getBoundingClientRect().width;
  })).toBe(true);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Expand Machinery" }).click();
  await expect(page.getByRole("link", { name: "Machines", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Close navigation" }).click();
  await expect(page.getByRole("dialog", { name: "Navigation menu" })).toHaveCount(0);
  await expect.poll(() => page.locator("#workspace-sidebar").evaluate((element) => getComputedStyle(element).visibility)).toBe("hidden");
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-mobile.png", fullPage: true });

  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "dark"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-mobile-dark.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-desktop-dark.png", fullPage: true });
});
