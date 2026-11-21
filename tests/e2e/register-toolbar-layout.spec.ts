import { expect, test, type Page } from "@playwright/test";
import type { Database } from "../../src/lib/models";
import { setReportingPreset } from "./helpers";

const registers = [
  ["/machinery", "Add machine", true],
  ["/daily-machinery-usage", "Record usage", true],
  ["/diesel", "Record diesel", true],
  ["/employees", "Add employee", false],
  ["/non-technical-employees", "Add employee", false],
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
  ["/work", "Add Work Entry", true],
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

        let reference: string[][] | undefined;
        for (const [path, action, hasDates] of registers) {
          await page.goto(path);
          const header = page.locator(".register-header").filter({ visible: true });
          const toolbar = page.locator(".register-toolbar").filter({ visible: true });
          await expect(header.getByRole("heading", { level: 1 }), path).toBeVisible();
          const search = toolbar.getByRole("textbox");
          const primary = toolbar.getByRole("button", { name: action, exact: true });
          await expect(search, path).toBeVisible();
          await expect(primary, path).toBeVisible();
          const searchBox = (await toolbar.locator(".search-input").boundingBox())!;
          const primaryBox = (await primary.boundingBox())!;
          const date = header.getByRole("button", { name: /date range:/i });
          await expect(date, path).toHaveCount(hasDates ? 1 : 0);
          const rowWrap = path.startsWith("/stores") && width === 320;
          if (!rowWrap) expect(Math.abs(searchBox.y + searchBox.height / 2 - primaryBox.y - primaryBox.height / 2), path).toBeLessThan(1);
          expect(searchBox.height, path).toBe(38);
          expect(primaryBox.height, path).toBeGreaterThanOrEqual(38);
          if (hasDates) {
            const dateBox = (await date.boundingBox())!;
            expect(Math.abs(dateBox.x + dateBox.width - primaryBox.x - primaryBox.width), path).toBeLessThan(1);
          }
          if (width === 1440) expect(searchBox.width, path).toBe(320);
          const typography = await header.locator("h1, .page-heading-copy p").evaluateAll(elements =>
            elements.map(element => {
              const css = getComputedStyle(element);
              return [css.fontFamily, css.fontSize, css.fontWeight, css.lineHeight, css.color, css.marginTop];
            }));
          reference ??= typography;
          expect(typography, path).toEqual(reference);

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
