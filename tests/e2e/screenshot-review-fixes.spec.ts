import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Database } from "../../src/lib/models";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import { reportingDateTrigger, setReportingPreset } from "./helpers";

const dates = [today(), shiftDay(today(), -1), shiftDay(today(), -2)];

async function seedReview(page: Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return page.evaluate(([newest, earlier, unmarked]) => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const [employee, other] = db.employees;
    employee.name = "Anwesh";
    const example = db.attendance[0];
    db.attendance = [
      { ...example, id: "review-present", employeeId: employee.id, date: newest, status: "Present" },
      { ...example, id: "review-absent", employeeId: employee.id, date: earlier, status: "Absent" },
      ...[newest, earlier, unmarked].map(date => ({ ...example, id: `review-other-${date}`, employeeId: other.id, date, status: "Present" as const })),
    ];
    const firstIssue = db.issues[0];
    db.issues = [
      { ...firstIssue, date: newest },
      { ...firstIssue, id: "review-open-issue", date: unmarked, title: "Loose handrail by loading bay", status: "In Progress" },
      { ...firstIssue, id: "review-resolved-issue", date: earlier, title: "Fixed access light", status: "Resolved", resolvedDate: newest },
    ];
    localStorage.setItem(key, JSON.stringify(db));
    return { employee: employee.id, todayIssue: firstIssue.title };
  }, dates);
}

async function applyRange(page: Page, from: string, to: string) {
  const dialog = (await setReportingPreset(page, "Custom"))!;
  await dialog.getByLabel("From", { exact: true }).fill(displayDate(from));
  await dialog.getByLabel("To", { exact: true }).fill(displayDate(to));
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function expectViewportFit(page: Page, width: number) {
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))).toBe(width);
}

async function expectIssueCounts(card: Locator, recorded: string, unresolved: string) {
  await expect(card.locator("dt")).toHaveText(["Recorded issues", "Unresolved issues"]);
  await expect(card.locator("dd")).toHaveText([recorded, unresolved]);
}

for (const width of [1440, 390, 320]) {
  test.describe(`screenshot review at ${width}px`, () => {
    test.use({ viewport: { width, height: width === 1440 ? 900 : 844 }, isMobile: width !== 1440, hasTouch: width !== 1440, reducedMotion: "reduce" });

    for (const theme of ["Light", "Dark"]) {
      test(`${theme} custom dates, individual attendance and site issues`, async ({ page }) => {
        const f = await seedReview(page);
        await page.getByRole("button", { name: "Appearance" }).click();
        await page.getByRole("radio", { name: theme, exact: true }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());

        for (const path of ["/attendance", "/daily-work-notes", "/tracking-groups/Materials", "/machinery"]) {
          await page.goto(path);
          await setReportingPreset(page, "All time");
          const trigger = reportingDateTrigger(page);
          const toolbar = page.locator(".register-toolbar");
          const before = (await toolbar.boundingBox())!.y;
          const custom = (await setReportingPreset(page, "Custom"))!;
          await expect(custom.getByLabel("From", { exact: true })).toBeVisible();
          await expect(custom.getByLabel("To", { exact: true })).toHaveValue(displayDate(dates[0]));
          await custom.getByLabel("From", { exact: true }).fill(displayDate(dates[0]));
          await custom.getByLabel("To", { exact: true }).fill(displayDate(dates[2]));
          await custom.getByRole("button", { name: "Apply", exact: true }).click();
          await expect(custom.getByRole("alert")).toHaveText("End date must be on or after the start date.");
          await expectViewportFit(page, width);
          await custom.getByRole("button", { name: "Cancel", exact: true }).click();
          await expect(custom).toBeHidden();
          await expect(trigger).toHaveText("All time");
          await applyRange(page, dates[2], dates[0]);
          await expect(trigger).toHaveAccessibleName(new RegExp(`Custom, ${displayDate(dates[2])} – ${displayDate(dates[0])}`));
          expect((await toolbar.boundingBox())!.y).toBeCloseTo(before, 0);
          await expect(page.locator(".register-header input")).toHaveCount(0);
          await expectViewportFit(page, width);
          const reopened = (await setReportingPreset(page, "Custom"))!;
          await reopened.getByLabel("Choose from date", { exact: true }).fill(dates[1]);
          await expect(reopened.getByLabel("From", { exact: true })).toHaveValue(displayDate(dates[1]));
          await reopened.getByLabel("From", { exact: true }).press("Escape");
          await expect(reopened).toBeHidden();
          await expect(trigger).toHaveAccessibleName(new RegExp(`Custom, ${displayDate(dates[2])} – ${displayDate(dates[0])}`));
          await setReportingPreset(page, "7 days");
          await expect(trigger).toHaveText("7 days");
          await setReportingPreset(page, "30 days");
          await expect(trigger).toHaveText("30 days");
        }

        await page.goto(`/attendance?employeeId=${encodeURIComponent(f.employee)}&period=Custom&from=${dates[2]}&to=${dates[0]}`);
        const filter = page.locator(".attendance-employee-filter");
        await expect(filter).toContainText("Employee: Anwesh");
        expect(await filter.evaluate(element => getComputedStyle(element).display)).toBe("flex");
        const table = page.locator(".attendance-days-table");
        await expect(table.locator("thead th")).toHaveText(["Sl. No.", "Date", "Attendance"]);
        await expect(page.getByRole("link", { name: "Manage employees", exact: true })).toHaveCount(0);
        const search = page.getByRole("textbox", { name: "Search attendance…" });
        await search.fill("Not recorded");
        await expect(table.locator("tbody tr")).toHaveCount(1);
        await expect(table.locator("tbody .badge")).toHaveText("Not recorded");
        await search.clear();
        const rows = table.locator("tbody tr");
        await expect(rows.locator("td:nth-child(2)")).toHaveText(dates.map(displayDate));
        await expect(rows.locator(".badge")).toHaveText(["Present", "Absent", "Not recorded"]);
        await expect(rows.nth(0).locator(".badge")).toHaveClass(/badge-green/);
        await expect(rows.nth(1).locator(".badge")).toHaveClass(/badge-red/);
        await expect(rows.nth(2).locator(".badge")).toHaveClass("badge");
        await rows.first().getByRole("button", { name: /View attendance for Anwesh/ }).press("Enter");
        const present = page.getByRole("dialog", { name: `Anwesh · ${displayDate(dates[0])}` });
        await expect(present).toContainText("Present");
        await present.getByRole("button", { name: "Close", exact: true }).last().click();
        await expect(present).toBeHidden();
        await rows.last().getByRole("button", { name: /View attendance for Anwesh/ }).click();
        const unmarked = page.getByRole("dialog", { name: `Anwesh · ${displayDate(dates[2])}` });
        await expect(unmarked).toContainText("Not recorded");
        await unmarked.getByRole("button", { name: "Close", exact: true }).last().click();
        await expect(unmarked).toBeHidden();
        await filter.getByRole("link", { name: "Clear filter", exact: true }).click();
        await expect(filter).toHaveCount(0);
        await expect(reportingDateTrigger(page)).toHaveAccessibleName(/Custom,/);
        await expect(table.locator("thead th")).toHaveText(["Sl. No.", "Date", "Total present", "Total absent"]);
        await expect(rows.locator("td:nth-child(3)")).toHaveText(["2", "1", "1"]);
        await expect(rows.locator("td:nth-child(4)")).toHaveText(["0", "1", "0"]);
        await expectViewportFit(page, width);

        await page.goto("/tracking-groups/Site%20Operations");
        await setReportingPreset(page, "All time");
        const issues = page.locator("section[aria-labelledby=site-issues-summary-heading]");
        const stores = page.locator("section[aria-labelledby=stores-summary-heading]");
        const storeBox = (await stores.boundingBox())!;
        const issueBox = (await issues.boundingBox())!;
        expect(issueBox.x).toBe(storeBox.x);
        expect(issueBox.width).toBe(storeBox.width);
        expect(issueBox.y).toBeGreaterThanOrEqual(storeBox.y + storeBox.height);
        const style = (element: Element) => {
          const css = getComputedStyle(element);
          return [css.padding, css.border, css.borderRadius];
        };
        expect(await issues.evaluate(style)).toEqual(await stores.evaluate(style));
        await expectIssueCounts(issues, "3", "2");
        await expect(issues.locator("thead th")).toHaveText(["Issue", "Reported", "Time open"]);
        await expect(issues.locator("tbody tr")).toHaveText([
          new RegExp(`${f.todayIssue}.*${displayDate(dates[0])}.*Today`),
          new RegExp(`Loose handrail by loading bay.*${displayDate(dates[2])}.*2 days`),
        ]);
        await expectViewportFit(page, width);
        const issueLink = issues.getByRole("link", { name: "Loose handrail by loading bay" });
        if (width === 1440) await issueLink.press("Enter");
        else await issueLink.tap();
        await expect(page.getByRole("dialog", { name: "Loose handrail by loading bay" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);

        await page.goto("/tracking-groups/Site%20Operations");
        await applyRange(page, dates[1], dates[1]);
        await expectIssueCounts(issues, "1", "0");
        await expect(issues).toContainText("No open issues.");
        await issues.getByRole("link", { name: "Site issues", exact: true }).click();
        await expect(page).toHaveURL(/\/issues\?/);
        await expect(reportingDateTrigger(page)).toHaveAccessibleName(new RegExp(`Custom, ${displayDate(dates[1])}`));
        await expect(page.getByRole("button", { name: "View Fixed access light", exact: true })).toBeVisible();
        await expectViewportFit(page, width);
      });
    }
  });
}

test("Site Operations retains and opens issues saved under an older field configuration", async ({ page }) => {
  await seedReview(page);
  const db: Database = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!));
  const original = db.issues[0];
  const title = "Historic configured gate issue";
  const catalogue = JSON.parse(readFileSync("src/lib/default-tracking-catalog.json", "utf8")).issues;
  const definition = {
    id: "issues", name: "Site issues", group: "Site Operations", version: 1,
    description: catalogue.description, parameters: catalogue.parameters,
  } as const;
  db.defaultTrackingEntries.push({
    id: original.id,
    projectId: original.projectId,
    metricId: "issues",
    definition,
    date: original.date,
    createdAt: original.createdAt,
    updatedAt: original.updatedAt,
    values: { date: original.date, title, description: original.description, severity: "Medium", status: "Open" },
  });
  db.issues.shift();
  await page.evaluate(fixture => localStorage.setItem("constat.database.v1", JSON.stringify(fixture)), db);

  await page.goto("/tracking-groups/Site%20Operations");
  await applyRange(page, original.date, original.date);
  const issues = page.locator("section[aria-labelledby=site-issues-summary-heading]");
  await expectIssueCounts(issues, "1", "1");
  await issues.getByRole("link", { name: title, exact: true }).click();
  const details = page.getByRole("dialog", { name: title, exact: true });
  await expect(details).toContainText(original.description);
  await details.getByText("Close", { exact: true }).click();
  await expect(details).toBeHidden();
  await expect(reportingDateTrigger(page)).toHaveAccessibleName(
    `Date range: Custom, ${displayDate(original.date)}`,
  );
});
