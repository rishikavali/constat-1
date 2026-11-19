import { expect, test } from "@playwright/test";

test("Machines directory keeps management in details and remains readable on phones", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-log");
  await expect(page.getByRole("heading", { name: "Work Sheet" })).toBeVisible();
  const workSheetStyles = await page.evaluate(() => {
    const style = (selector: string) => {
      const element = document.querySelector(selector)!;
      const computed = getComputedStyle(element);
      return { font: computed.fontFamily, size: computed.fontSize, weight: computed.fontWeight,
        line: computed.lineHeight, color: computed.color, background: computed.backgroundColor,
        padding: computed.padding, height: Math.round(element.getBoundingClientRect().height) };
    };
    return {
      title: style(".work-sheet-page h1"), subtitle: style(".work-sheet-page .page-heading p"),
      add: style(".work-sheet-page .workspace-header-controls .btn"),
      date: style(".work-sheet-page .dashboard-date-filter > select"),
      heading: style(".work-sheet-page .work-value-table th"),
      serial: style(".work-sheet-page .work-value-table .work-serial"),
      cell: style(".work-sheet-page .work-value-table .work-name"),
      unit: style(".work-sheet-page .work-value-table .work-unit"),
      link: style(".work-sheet-page .work-item-open"),
    };
  });
  await page.goto("/machinery");

  await expect(page.getByRole("heading", { name: "Machines", exact: true })).toBeVisible();
  await expect(page.locator(".desktop-breadcrumb")).toContainText(["Workspace", "Machinery", "Machines"]);
  await expect(page.getByRole("combobox", { name: "Filter type" })).toHaveCount(0);
  await expect(page.locator(".machinery-records-table thead tr th")).toHaveText([
    "Sl. No.", "Machine", "Identification", "Meter unit", "Status", "",
  ]);
  await expect(page.locator(".machinery-records-table tbody strong")).toHaveCount(0);
  await expect(page.locator(".machinery-records-table .badge-green > span").first()).toBeVisible();
  await expect(page.locator(".machinery-records-table tbody tr").first().getByRole("button", { name: /^View / })).toBeVisible();
  await expect(page.locator(".machinery-records-table tbody tr").first().getByRole("button", { name: /^Actions for / })).toHaveCount(0);
  const styles = await page.evaluate(() => {
    const style = (selector: string) => {
      const element = document.querySelector(selector)!;
      const computed = getComputedStyle(element);
      return { font: computed.fontFamily, size: computed.fontSize, weight: computed.fontWeight,
        line: computed.lineHeight, color: computed.color, background: computed.backgroundColor,
        padding: computed.padding, borderWidth: computed.borderTopWidth, decoration: computed.textDecorationLine,
        height: Math.round(element.getBoundingClientRect().height) };
    };
    return {
      title: style(".machines-page h1"), subtitle: style(".machines-page .page-heading p"),
      search: style(".machines-page .machines-search input"), add: style(".machines-add-action"),
      date: style(".machines-page .dashboard-standing-filter-trigger"),
      heading: style(".machinery-records-table th"), cell: style(".machinery-records-table td"),
      machineName: style(".machinery-records-table td:nth-child(2)"),
      unit: style(".machinery-records-table td.work-unit"),
      badge: style(".machinery-records-table .badge-green"), view: style(".machine-view-column .btn"),
      count: style(".machines-page .table-external-pagination"),
      table: style(".machines-page .machinery-records-table"),
      columnWidths: [...document.querySelectorAll(".machinery-records-table thead th")].map((element) => Math.round(element.getBoundingClientRect().width)),
    };
  });
  expect(styles.title).toMatchObject(workSheetStyles.title);
  expect(styles.subtitle).toMatchObject(workSheetStyles.subtitle);
  expect(styles.search).toMatchObject({ size: workSheetStyles.subtitle.size, weight: workSheetStyles.subtitle.weight });
  expect(styles.add).toMatchObject({ size: workSheetStyles.add.size, weight: workSheetStyles.add.weight, height: workSheetStyles.add.height, padding: workSheetStyles.add.padding });
  expect(styles.date).toMatchObject({ size: workSheetStyles.date.size, weight: workSheetStyles.date.weight, height: workSheetStyles.date.height });
  expect(styles.heading).toMatchObject(workSheetStyles.heading);
  expect(styles.cell).toMatchObject({ ...workSheetStyles.serial, height: styles.cell.height });
  expect(styles.machineName).toMatchObject({ ...workSheetStyles.cell, height: styles.machineName.height });
  expect(styles.unit).toMatchObject({ ...workSheetStyles.unit, height: styles.unit.height });
  expect(styles.badge).toMatchObject({ color: "rgb(20, 91, 50)", background: "rgb(229, 245, 233)", borderWidth: "1px" });
  expect(styles.view).toMatchObject({ size: workSheetStyles.link.size, weight: workSheetStyles.link.weight,
    color: workSheetStyles.link.color, background: workSheetStyles.link.background, decoration: "underline" });
  expect(styles.count).toMatchObject({ size: workSheetStyles.subtitle.size, weight: workSheetStyles.subtitle.weight,
    color: workSheetStyles.subtitle.color });
  expect(styles.table.background).toBe("rgba(0, 0, 0, 0)");
  expect(styles.table.borderWidth).toBe("0px");
  expect([styles.title, styles.search, styles.add, styles.heading, styles.cell, styles.badge, styles.view].every((value) => value.font === styles.title.font)).toBe(true);
  const [serialWidth, ...dataWidths] = styles.columnWidths;
  expect(serialWidth).toBeLessThan(Math.min(...dataWidths));
  expect(Math.max(...dataWidths) - Math.min(...dataWidths)).toBeLessThanOrEqual(1);
  const identifications = page.locator(".machinery-records-table :is(th, td):nth-child(3)");
  const idEdges = await identifications.evaluateAll(cells => cells.map(cell => {
    const style = getComputedStyle(cell);
    return { align: style.textAlign, padding: style.paddingRight, right: cell.getBoundingClientRect().right };
  }));
  for (const edge of idEdges) expect(edge).toEqual({ ...idEdges[0], align: "right", padding: "9px" });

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

  await page.getByPlaceholder("Search machines…").fill("QA-EX-43");
  await expect(row.locator("td").first()).toHaveText("1");
  await page.getByPlaceholder("Search machines…").fill("no-such-machine");
  await expect(page.getByText("No matching records")).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileMachines = await page.evaluate(() => {
    const read = (selector: string) => {
      const computed = getComputedStyle(document.querySelector(selector)!);
      return { font: computed.fontFamily, size: computed.fontSize, weight: computed.fontWeight,
        padding: computed.padding, color: computed.color, background: computed.backgroundColor };
    };
    return { heading: read(".machinery-records-table th"), cell: read(".machinery-records-table td:nth-child(2)"),
      view: read(".machine-view-column .btn") };
  });
  await page.goto("/work-log");
  await expect(page.getByRole("heading", { name: "Work Sheet" })).toBeVisible();
  const mobileWorkSheet = await page.evaluate(() => {
    const read = (selector: string) => {
      const computed = getComputedStyle(document.querySelector(selector)!);
      return { font: computed.fontFamily, size: computed.fontSize, weight: computed.fontWeight,
        padding: computed.padding, color: computed.color, background: computed.backgroundColor };
    };
    return { heading: read(".work-sheet-page .work-value-table th"), cell: read(".work-sheet-page .work-value-table .work-name"),
      view: read(".work-sheet-page .work-item-open") };
  });
  expect(mobileMachines.heading).toEqual(mobileWorkSheet.heading);
  expect(mobileMachines.cell).toEqual(mobileWorkSheet.cell);
  expect(mobileMachines.view).toMatchObject({ font: mobileWorkSheet.view.font,
    size: mobileWorkSheet.view.size, weight: mobileWorkSheet.view.weight,
    color: mobileWorkSheet.view.color, background: mobileWorkSheet.view.background });
  await page.goto("/machinery");
  await expect(page.getByRole("heading", { name: "Machines", exact: true })).toBeVisible();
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
  await expect(page.locator(".machinery-records-table th").first()).toHaveCSS("background-color", "rgb(21, 22, 24)");
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-mobile-dark.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-desktop-dark.png", fullPage: true });
});

test("filtered machine numbers continue across pages", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/machinery");
  await expect(page.getByRole("button", { name: /^View / }).first()).toBeVisible();
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const machine = db.machines[0];
    for (let n = 1; n <= 17; n++) {
      db.machines.push({ ...machine, id: crypto.randomUUID(), name: `Paging test machine ${n}` });
    }
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.reload();
  const search = page.getByPlaceholder("Search machines…");
  await search.fill("Paging test machine");
  const numbers = page.locator(".machinery-records-table tbody td:first-child");
  await expect(numbers).toHaveText(Array.from({ length: 15 }, (_, i) => String(i + 1)));
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(numbers).toHaveText(["16", "17"]);
  await search.fill("Paging test machine 17");
  await expect(numbers).toHaveText(["1"]);
});
