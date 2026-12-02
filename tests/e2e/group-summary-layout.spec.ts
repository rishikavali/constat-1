import { expect, test, type Page } from "@playwright/test";
import type { Database } from "../../src/lib/models";
import { setReportingPreset } from "./helpers";

const groups = [
  ["/tracking-groups/Machinery", "Machinery", "Machinery Usage", "/daily-machinery-usage"],
  ["/tracking-groups/Attendance", "Workforce", "Employee attendance", "/attendance"],
  ["/tracking-groups/Materials", "Materials", "Steel", "/steel"],
  ["/tracking-groups/Accounts", "Accounts", "Daily Expenses", "/accounts"],
  ["/work-activities", "Work Log", "Work Sheet", "/work-log"],
  ["/tracking-groups/Site%20Operations", "Site Operations", "Stores", "/stores"],
  ["/tracking-groups/summary-qa", "Bridge Works", "Bridge deck checks with additional detail", "/custom-tracking/summary-qa-tracker"],
] as const;

async function seedCustomGroup(page: Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const stamp = new Date().toISOString();
    const definition = {
      id: "summary-qa-tracker", projectId, name: "Bridge deck checks with additional detail",
      description: "Review bridge deck preparation.", dataType: "number" as const, unit: "running ft",
      status: "Active" as const, metricRole: "activity" as const, showOnDashboard: true,
      parameters: [{ id: "length", name: "Length checked", dataType: "number" as const,
        unit: "running ft", required: true, showOnDashboard: true }], createdAt: stamp, updatedAt: stamp,
    };
    db.customTrackingDefinitions.push(definition);
    const workspace = db.trackingWorkspaces.find(row => row.projectId === projectId)!;
    workspace.groups = [...(workspace.groups ?? []), { id: "summary-qa", name: "Bridge Works", description: "Review bridge records." }];
    workspace.customItems.push({ definitionId: definition.id, group: "summary-qa" });
    db.customTrackingEntries.push({
      id: "summary-qa-record", projectId, definitionId: definition.id, date: db.labour.at(-1)!.date, value: "",
      values: { length: "14.5" }, definition, createdAt: stamp, updatedAt: stamp,
    });
    localStorage.setItem(key, JSON.stringify(db));
  });
}

for (const width of [1440, 390, 320]) {
  test.describe(`group summaries at ${width}px`, () => {
    test.use({ viewport: { width, height: width === 1440 ? 900 : 844 }, isMobile: width !== 1440, hasTouch: width !== 1440, reducedMotion: "reduce" });
    for (const theme of ["Light", "Dark"]) {
      test(`${theme} summary styling, period and register boundaries`, async ({ page }) => {
        await seedCustomGroup(page);
        await page.getByRole("button", { name: "Appearance" }).click();
        await page.getByRole("radio", { name: theme, exact: true }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());
        for (const [path, title, section, destination] of groups) {
          await page.goto(path);
          const summary = page.locator(".group-summary-page");
          const heading = summary.getByRole("heading", { level: 1, name: title, exact: true });
          await expect(heading, path).toBeVisible();
          await expect(summary.getByText("Summary", { exact: true })).toBeVisible();
          await setReportingPreset(page, "All time");
          const main = page.locator("#main-content");
          await expect(main).toHaveCSS("background-color", theme === "Light" ? "rgb(242, 242, 242)" : "rgb(11, 12, 14)");
          await expect(main).toHaveCSS("background-image", "none");
          await expect(main).toHaveCSS("opacity", "1");
          const card = summary.getByRole("region", { name: section, exact: true });
          await expect(card).toHaveCSS("background-color", theme === "Light" ? "rgb(255, 255, 255)" : "rgb(21, 22, 24)");
          await expect(card).toHaveCSS("border-radius", "10px");
          await expect(card).toHaveCSS("border-top-width", "1px");
          expect(await summary.locator(".group-summary-card thead th").evaluateAll(cells =>
            cells.every(cell => getComputedStyle(cell).backgroundColor === "rgba(0, 0, 0, 0)")), path).toBe(true);
          expect(await summary.locator(".group-summary-card a").evaluateAll(links =>
            links.every(link => getComputedStyle(link).textDecorationLine === "none")), path).toBe(true);
          expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)), path).toBe(width);
          if (title === "Bridge Works") await expect(card.locator("dd")).toHaveText("14.5 running ft");
          const sectionLink = card.getByRole("link", { name: section, exact: true });
          await expect(sectionLink.locator("svg")).toBeVisible();
          if (width === 1440) {
            await sectionLink.hover();
            await expect(sectionLink).toHaveCSS("text-decoration-line", "none");
            await page.keyboard.press("Tab");
          }
          await sectionLink.press("Enter");
          await expect.poll(() => new URL(page.url()).pathname).toBe(destination);
          expect(new URL(page.url()).searchParams.get("period"), path).toBe("All time");
          await expect(page.locator(".records-heading").first().getByText("Records", { exact: true })).toBeVisible();
          await expect(page.locator("#main-content")).toHaveCSS("background-color", theme === "Light" ? "rgb(255, 255, 255)" : "rgb(0, 0, 0)");
          const headers = page.locator(".record-table-frame thead th");
          if (await headers.count()) await expect(headers.first()).toHaveCSS("background-color", theme === "Light" ? "rgb(242, 242, 242)" : "rgb(21, 22, 24)");
        }
      });
    }
  });
}
