import { expect, test } from "@playwright/test";

test("Machines directory keeps management in details and remains readable on phones", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/tracking-groups/Machinery");
  const summary = page.locator(".machinery-overview-diesel-table");
  await expect(summary).toBeVisible();
  const tableStyle = (element: Element) => {
    const cell = (target: Element) => {
      const style = getComputedStyle(target);
      return { font: style.fontFamily, size: style.fontSize, weight: style.fontWeight, line: style.lineHeight, spacing: style.letterSpacing,
        padding: style.padding, divider: style.borderBottom, background: style.backgroundColor, color: style.color };
    };
    return { heading: cell(element.querySelector("th")!), data: cell(element.querySelector("tbody tr > :nth-child(2)")!) };
  };
  const reference = await summary.evaluate(tableStyle);
  await page.goto("/machinery");
  await expect(page.getByRole("heading", { name: "Machines", exact: true })).toBeVisible();
  await expect(page.locator(".desktop-breadcrumb:not(svg)")).toHaveText(["Workspace", "Machines"]);
  await expect(page.getByRole("combobox", { name: "Filter type" })).toHaveCount(0);
  const table = page.locator(".machinery-records-table table");
  await expect(table.locator("th")).toHaveText(["Sl. No.", "Machine", "Machine type", "Identification", "Meter unit", "Status"]);
  await expect(table.locator(".badge-green > span").first()).toBeVisible();
  await expect(table.locator("tbody .workspace-record-trigger").first()).toBeVisible();
  const styles = await table.evaluate(tableStyle);
  expect(styles.heading).toEqual({ ...reference.heading, weight: "700",
    divider: styles.data.divider, background: "rgb(242, 242, 242)", color: "rgb(17, 18, 20)" });
  expect(styles.data).toMatchObject({ font: reference.data.font, size: reference.data.size, weight: "700",
    line: reference.data.line, spacing: reference.data.spacing, padding: reference.data.padding, color: "rgb(17, 18, 20)" });
  const [serialWidth, ...dataWidths] = await table.locator("th").evaluateAll(headers =>
    headers.map(header => Math.round(header.getBoundingClientRect().width)));
  expect(serialWidth).toBeLessThan(Math.min(...dataWidths));
  expect(Math.max(...dataWidths) - Math.min(...dataWidths)).toBeLessThanOrEqual(1);
  const identifications = table.locator(":is(th, td):nth-child(4)");
  const idEdges = await identifications.evaluateAll(cells => cells.map(cell => {
    const style = getComputedStyle(cell);
    return { align: style.textAlign, padding: style.paddingRight, right: cell.getBoundingClientRect().right };
  }));
  expect(idEdges.every(edge => edge.align === "right" && edge.padding === idEdges[0].padding && edge.right === idEdges[0].right)).toBe(true);
  for (const cell of await table.locator(":is(th, td):nth-child(5)").all()) await expect(cell).toHaveCSS("text-align", "center");

  const longName = "Long named hydraulic excavator used for the north pier foundation";
  await page.getByRole("button", { name: "Add machine" }).click();
  const add = page.getByRole("dialog", { name: "Add Machine" });
  await add.getByLabel("Machine name").fill(longName);
  await add.getByLabel("Machine type").fill("Backhoe");
  await add.getByLabel("Registration / identification").fill("QA-EX-42");
  await add.getByLabel("Meter unit").selectOption("Hours");
  await add.getByRole("button", { name: "Save machine" }).click();
  await expect(add).toHaveCount(0);
  await page.reload();
  const row = page.locator(".machinery-records-table tbody tr").filter({ hasText: longName });
  await expect(row).toContainText("QA-EX-42");
  await expect(row.getByRole("cell", { name: "Backhoe", exact: true })).toBeVisible();
  await expect(row).toContainText("Hours");
  await expect(page.locator(".machines-page .record-table-frame > .pagination")).toContainText("machines");
  await expect(page.locator(".machinery-records-table .pagination").getByRole("button", { name: "Next page" })).toHaveCount(0);
  const originalCreatedAt = await page.evaluate((name) => JSON.parse(localStorage.getItem("constat.database.v1")!).machines.find((machine: { name: string }) => machine.name === name).createdAt as string, longName);
  await page.getByRole("button", { name: "Expand Machinery" }).click();
  await expect(page.getByRole("link", { name: "Machines", exact: true })).toHaveAttribute("aria-current", "page");
  await expect.poll(() => page.getByRole("link", { name: "Machines", exact: true }).evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(0, 0, 0)");
  await expect.poll(() => page.getByRole("link", { name: "Machines", exact: true }).evaluate((element) => getComputedStyle(element.closest(".nav-group-content")!).opacity)).toBe("1");
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-desktop.png", fullPage: true });

  await row.getByRole("button", { name: `View ${longName}` }).click();
  const details = page.getByRole("dialog", { name: longName, exact: true });
  await expect(details).toContainText("QA-EX-42");
  await expect(details).toContainText("Backhoe");
  await expect(details.getByRole("button", { name: "Edit record" })).toBeVisible();
  await details.getByRole("button", { name: "Edit record" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Machine" });
  await edit.getByLabel("Registration / identification").fill("QA-EX-43");
  await edit.getByLabel("Machine type").fill("Tracked backhoe");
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
  await custom.getByLabel("From", { exact: true }).fill(previousDay.toISOString().slice(0, 10));
  await custom.getByLabel("To", { exact: true }).fill(previousDay.toISOString().slice(0, 10));
  await custom.getByRole("button", { name: "Apply" }).click();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toHaveCount(0);
  await page.getByRole("button", { name: /Machines date range/ }).click();
  await page.getByRole("menuitem", { name: "All time" }).click();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toBeVisible();

  await page.getByPlaceholder("Search machines…").fill("QA-EX-43");
  await expect(row.locator("td").first()).toHaveText("1");
  await page.getByPlaceholder("Search machines…").fill("Tracked backhoe");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(row.getByRole("cell", { name: "Tracked backhoe", exact: true })).toBeVisible();
  await page.getByPlaceholder("Search machines…").fill("no-such-machine");
  await expect(page.getByText("No matching records")).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const cell of await table.locator(":is(th, td):nth-child(5)").all()) await expect(cell).toHaveCSS("text-align", "center");
  await expect(row.getByRole("cell", { name: "Tracked backhoe", exact: true })).toBeVisible();
  await expect(table.locator("tbody td:nth-child(2)").first()).toHaveCSS("font-weight", "700");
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
  await expect(row.getByRole("cell", { name: "Tracked backhoe", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator(".machinery-records-table th").first()).toHaveCSS("background-color", "rgb(21, 22, 24)");
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-mobile-dark.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(row.getByRole("cell", { name: "Tracked backhoe", exact: true })).toBeVisible();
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
