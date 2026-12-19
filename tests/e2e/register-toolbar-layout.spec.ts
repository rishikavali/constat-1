import { expect, test, type Locator, type Page } from "@playwright/test";
import { displayDate, today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";
import { setReportingPreset } from "./helpers";

const registers = [
  ["/machinery", "Add machine", true],
  ["/daily-machinery-usage", "Record one machine", true],
  ["/diesel", "Record diesel", true],
  ["/employees", "Add technical employee", false],
  ["/attendance", "Mark attendance", true],
  ["/labour", "Record labour count", true],
  ["/steel", "Add Steel Entry", true],
  ["/cement", "Add Cement Entry", true],
  ["/fine-aggregate", "Add Fine Aggregate Entry", true],
  ["/coarse-aggregate", "Add Coarse Aggregate Entry", true],
  ["/materials", "Add Material Transaction", true],
  ["/accounts", "Record expense", true],
  ["/work-log", "Add entry", true],
  ["/daily-work-notes", "Add daily note", true],
  ["/stores", "Add item", false],
  ["/stores?tab=usage", "Record usage", true],
  ["/issues", "Report issue", true],
  ["/concrete", "Add Concrete Entry", true],
  ["/custom-tracking/review-piers", "Add record", true],
  ["/custom-tracking/review-supplies", "Add entry", true],
] as const;

async function openDemo(page: Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const stamp = new Date().toISOString();
    db.employees.find(employee => employee.projectId === projectId)!.employeeType = "Non-Technical";
    const textField = (id: string, name: string, required = false) =>
      ({ id, name, required, dataType: "text" as const, unit: "", showOnDashboard: false });
    const base = { projectId, createdAt: stamp, updatedAt: stamp, status: "Active" as const,
      dataType: "text" as const, unit: "", showOnDashboard: false, metricRole: "activity" as const };
    const piers = { ...base, id: "review-piers", name: "Pier inspections", description: "Review saved inspections.",
      parameters: [textField("pier", "Pier", true)] };
    const supplies = { ...base, id: "review-supplies", name: "Cable ties", description: "Review stock movement.",
      parameters: [textField("type", "Type", true),
        { id: "quantity", name: "Quantity", dataType: "number" as const, unit: "packs", required: true, showOnDashboard: false },
        textField("supplier", "Supplier"), textField("reference", "Reference"), textField("notes", "Notes")] };
    db.customTrackingDefinitions.push(piers, supplies);
    const workspace = db.trackingWorkspaces.find(item => item.projectId === projectId)!;
    workspace.customItems.push({ definitionId: piers.id, group: "Daily Work" }, { definitionId: supplies.id, group: "Materials" });
    const date = db.labour.at(-1)!.date;
    db.customTrackingEntries.push(
      { id: "review-pier-entry", definitionId: piers.id, projectId, date, value: "", values: { pier: "Pier 12" }, createdAt: stamp, updatedAt: stamp, definition: piers },
      { id: "review-supplies-entry", definitionId: supplies.id, projectId, date, value: "", values: { type: "Received", quantity: "12", notes: "Delivered to Block A" }, createdAt: stamp, updatedAt: stamp, definition: supplies },
    );
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: "Record one machine", exact: true }).click();
  const usage = page.getByRole("dialog", { name: "Record usage", exact: true });
  await usage.getByRole("combobox", { name: "Machine" }).selectOption({ label: "Excavator 01" });
  await expect(usage.getByLabel(/Opening meter \(h\)/)).toBeVisible();
  await usage.getByRole("spinbutton", { name: /Opening meter/ }).fill("10");
  await usage.getByRole("spinbutton", { name: /Closing meter/ }).fill("15");
  await usage.getByRole("button", { name: "Save usage" }).click();
  await expect(usage).toBeHidden();
  await expect(page.getByRole("button", { name: `View Excavator 01 usage on ${displayDate(today())}`, exact: true })).toBeVisible();
}

function pageHeadingStyles(header: Locator) {
  return header.evaluate(element => {
    const styles = (selector: string) => {
      const { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, color, marginTop } =
        getComputedStyle(element.querySelector(selector)!);
      return { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, color, marginTop };
    };
    return {
      title: styles("h1"),
      description: styles(".page-heading-copy p"),
      label: styles(".workspace-page-label"),
    };
  });
}

function textStyles(cells: Locator) {
  return cells.evaluateAll(elements => elements.map(element => {
    const css = getComputedStyle(element);
    return {
      size: [css.fontFamily, css.fontSize, css.lineHeight, css.letterSpacing],
      padding: css.padding,
      weight: css.fontWeight,
      color: css.color,
    };
  }));
}

async function summaryTypography(page: Page) {
  const summaries = [
    ["/tracking-groups/Machinery", ".machinery-overview-diesel-table"],
    ["/tracking-groups/Attendance", ".workforce-overview-table"],
  ];
  const styles = [];
  for (const [path, selector] of summaries) {
    await page.goto(path);
    await setReportingPreset(page, "All time");
    const table = page.locator(selector);
    const serial = table.locator('tbody [data-table-column="serial"]').first();
    await expect(serial).toBeVisible();
    styles.push({
      heading: await pageHeadingStyles(page.locator(".group-summary-page .register-header")),
      column: (await textStyles(table.locator("thead th").first()))[0],
      serial: (await textStyles(serial))[0],
    });
  }
  expect(styles[1]).toEqual(styles[0]);
  return styles[0];
}

for (const width of [1440, 390, 320]) {
  test.describe(`register headers at ${width}px`, () => {
    test.use({ viewport: { width, height: width === 1440 ? 900 : 844 }, isMobile: width !== 1440, hasTouch: width !== 1440, reducedMotion: "reduce" });
    for (const theme of ["Light", "Dark"]) {
      test(`${theme} with matched title, date, search and action layout`, async ({ page }) => {
        await openDemo(page);
        await page.getByRole("button", { name: "Appearance" }).click();
        await page.getByRole("radio", { name: theme, exact: true }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());

        const reference = await summaryTypography(page);
        for (const [path, action, hasDates] of registers) {
          await page.goto(path);
          const header = page.locator(".register-header").filter({ visible: true });
          const toolbar = page.locator(".register-toolbar").filter({ visible: true });
          await expect(header.getByRole("heading", { level: 1 }), path).toBeVisible();
          await expect(header.getByText("Records", { exact: true }), path).toBeVisible();
          const search = toolbar.getByRole("textbox");
          const employees = path === "/employees";
          const primary = (employees ? page.locator(".employee-register-heading") : toolbar).getByRole("button", { name: action, exact: true });
          await expect(search, path).toBeVisible();
          await expect(primary, path).toBeVisible();
          const searchBox = (await toolbar.locator(".search-input").boundingBox())!;
          const primaryBox = (await primary.boundingBox())!;
          const date = header.getByRole("button", { name: /date range:/i });
          await expect(date, path).toHaveCount(hasDates ? 1 : 0);
          const inlineFilters = path.startsWith("/stores") || ["/issues", "/materials", "/work-log", "/concrete"].includes(path);
          const mayWrap = inlineFilters && width !== 1440;
          if (employees) {
            expect(primaryBox.y, path).toBeGreaterThan(searchBox.y + searchBox.height);
            for (const heading of await page.locator(".employee-register-heading").all()) {
              const title = (await heading.getByRole("heading").boundingBox())!;
              const action = (await heading.getByRole("button").boundingBox())!;
              expect(action.x, path).toBeGreaterThan(title.x);
              expect(Math.abs(title.y + title.height / 2 - action.y - action.height / 2), path).toBeLessThan(1);
            }
          } else if (path === "/daily-machinery-usage" && width <= 520) {
            const batch = toolbar.getByRole("button", { name: "Record multiple machines", exact: true });
            const batchBox = (await batch.boundingBox())!;
            expect(primaryBox.y).toBeGreaterThan(searchBox.y + searchBox.height);
            expect(batchBox.y).toBe(primaryBox.y);
            expect(batchBox.height).toBe(primaryBox.height);
            expect(batchBox.x + batchBox.width).toBeLessThan(primaryBox.x);
          } else if (!mayWrap) expect(Math.abs(searchBox.y + searchBox.height / 2 - primaryBox.y - primaryBox.height / 2), path).toBeLessThan(1);
          else expect(primaryBox.y + primaryBox.height, path).toBeGreaterThanOrEqual(searchBox.y + searchBox.height);
          expect(searchBox.height, path).toBe(38);
          expect(primaryBox.height, path).toBeGreaterThanOrEqual(38);
          if (hasDates) {
            const dateBox = (await date.boundingBox())!;
            expect(Math.abs(dateBox.x + dateBox.width - primaryBox.x - primaryBox.width), path).toBeLessThan(1);
          }
          if (width === 1440) expect(searchBox.width, path).toBe(320);
          expect(await pageHeadingStyles(header), path).toEqual(reference.heading);
          const frame = page.locator(".record-table-frame").first();
          await expect(frame, path).toBeVisible();
          await expect(frame, path).toHaveCSS("border-radius", "10px");
          await expect(frame, path).toHaveCSS("border-top-width", "1px");
          const [count] = await textStyles(frame.locator(":scope > .pagination > span"));
          expect(count, path).toMatchObject({ size: reference.serial.size, weight: "400", color: reference.heading.description.color });

          const table = frame.getByRole("table");
          const headings = table.getByRole("columnheader");
          await expect(headings.first(), path).toHaveText("Sl. No.");
          const headingStyles = await textStyles(headings);
          for (const style of headingStyles) expect(style, path).toMatchObject({
            size: reference.column.size, padding: reference.column.padding, weight: "700", color: reference.heading.title.color,
          });
          await expect(headings.first(), path).toHaveCSS("background-color", theme === "Light" ? "rgb(242, 242, 242)" : "rgb(21, 22, 24)");
          await expect(table.getByRole("columnheader", { name: "Actions", exact: true }), path).toHaveCount(0);

          const row = table.locator("tbody tr").first();
          await expect(row, path).toBeVisible();
          for (const cell of await textStyles(row.locator("td"))) {
            expect(cell, path).toMatchObject({ size: reference.serial.size, padding: reference.serial.padding });
          }
          for (const cell of await textStyles(row.locator('td:is([data-table-column="serial"], [data-table-column="date"])'))) {
            expect(cell.weight, path).toBe("400");
          }
          await expect(row.locator("td:not([data-table-column])").first(), path).toHaveCSS("font-weight", "700");
          for (const value of await textStyles(row.locator(".work-unit, td:not([data-table-column]) strong"))) {
            expect(value.size, path).toEqual(reference.serial.size);
          }

          if (path.startsWith("/stores")) {
            const toggle = toolbar.getByRole("tablist", { name: "Stores sections" });
            await expect(toggle).toBeVisible();
            const toggleBox = (await toggle.boundingBox())!;
            expect(toggleBox.x - searchBox.x - searchBox.width).toBeCloseTo(width === 1440 ? 12 : 8, 0);
            expect(Math.abs(toggleBox.y + toggleBox.height / 2 - searchBox.y - searchBox.height / 2)).toBeLessThan(1);
            const table = page.locator(path.includes("usage") ? ".stores-usage-table" : ".stores-items-table");
            const tableBox = (await table.boundingBox())!;
            const toolbarBox = (await toolbar.boundingBox())!;
            expect(tableBox.y - toolbarBox.y - toolbarBox.height).toBeCloseTo(18, 0);
          }
          expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)), path).toBe(width);
        }

        for (const [path, searchTerm] of [["/custom-tracking/review-piers", "Pier 12"], ["/custom-tracking/review-supplies", "Delivered to Block A"]]) {
          await page.goto(path);
          await setReportingPreset(page, "All time");
          const search = page.locator(".register-toolbar").getByRole("textbox");
          await search.fill("no matching search term");
          await expect(page.getByRole("heading", { name: "No matching records", exact: true })).toBeVisible();
          await search.fill(searchTerm);
          await expect(page.locator(".table-panel tbody tr")).toHaveCount(1);
          await page.locator(".table-panel tbody tr").getByRole("button", { name: /^View / }).click();
          await expect(page.getByRole("dialog")).toContainText(searchTerm);
          await page.keyboard.press("Escape");
        }
      });
    }
  });
}
