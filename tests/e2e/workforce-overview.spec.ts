import { expect, test, type Locator, type Page } from "@playwright/test";
import { shiftDay, today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";

const overviewPath = "/tracking-groups/Attendance";
const description = "Attendance and labour summary.";

async function descriptionStyle(paragraph: Locator, text: string) {
  await expect(paragraph).toHaveText(text);
  return paragraph.evaluate(element => {
    const { fontFamily, fontSize, fontWeight, lineHeight, color, marginTop } = getComputedStyle(element);
    return { fontFamily, fontSize, fontWeight, lineHeight, color, marginTop };
  });
}

async function chooseCustomPeriod(page: Page, from: string, to: string) {
  await page.getByRole("button", { name: /^Workforce date range:/ }).click();
  await page.getByRole("menuitem", { name: "Custom", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Custom date range" });
  await dialog.getByLabel("From", { exact: true }).fill(from);
  await dialog.getByLabel("To", { exact: true }).fill(to);
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog).toBeHidden();
}

for (const width of [1440, 390]) {
  test(`Workforce matches the group summary typography and carries filtered summaries at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    await page.addInitScript(() => {
      let previous: string | null | undefined;
      new MutationObserver(() => {
        const paragraph = document.querySelector(".register-header .page-heading p");
        if (paragraph && paragraph.textContent !== previous) {
          previous = paragraph.textContent;
          performance.mark("workforce-description", { detail: previous });
        }
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    await page.goto("/demo-login");
    await page.getByRole("button", { name: "Explore as Super Admin" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    const days = Array.from({ length: 7 }, (_, index) => shiftDay(today(), index - 7));
    const employeeId = await page.evaluate(days => {
      const key = "constat.database.v1";
      const db: Database = JSON.parse(localStorage.getItem(key)!);
      const employees = db.employees.slice(0, 5);
      employees.forEach((employee, index) => {
        employee.employeeType = index < 2 ? "Technical" : "Non-Technical";
      });
      db.attendance = days.flatMap((date, dayIndex) => employees.map((employee, index) => ({
        ...db.attendance[0], id: `attendance-${date}-${employee.id}`, date,
        employeeId: employee.id, status: dayIndex === 0 && index >= 2 ? "Absent" : "Present",
      })));
      db.labour = [9, 8, 8, 8, 0].map((count, index) => ({
        ...db.labour[0], id: `labour-${days[index]}`, date: days[index], count,
      }));
      localStorage.setItem(key, JSON.stringify(db));
      return employees[1].id;
    }, days);

    await page.goto("/tracking-groups/Machinery");
    const summaryStyle = await descriptionStyle(page.locator(".group-summary-page .page-heading p"), "Usage and diesel summary.");
    await page.goto(overviewPath);
    const workforceDescription = page.locator(".register-header .page-heading p");
    expect(await descriptionStyle(workforceDescription, description)).toEqual(summaryStyle);
    expect(await page.evaluate(() => performance.getEntriesByName("workforce-description")
      .map(mark => (mark as PerformanceMark).detail))).toEqual([description]);

    const attendance = page.getByRole("region", { name: "Employee attendance" });
    const table = attendance.getByRole("table");
    const body = table.locator("tbody");
    const footer = table.locator("tfoot");
    const labour = page.getByRole("region", { name: "Labour", exact: true });
    const stats = labour.locator("dd");
    await expect(table.getByRole("columnheader")).toHaveText(["Sl. No.", "Employee", "Designation", "Category", "Present (days)", "Absent (days)"]);
    await expect(body.locator("td:first-child")).toHaveText(["1", "2", "3", "4", "5"]);
    await expect(body.locator(".workforce-overview-category")).toHaveText(["Technical", "Technical", "Non-technical", "Non-technical", "Non-technical"]);
    await expect(body.getByText("Arjun Patel", { exact: true })).toHaveCount(0);
    await expect(footer.getByRole("rowheader")).toHaveText("Total employee-days");
    await expect(footer.getByRole("cell")).toHaveText(["32", "3"]);
    await expect(body.getByRole("link").first()).toHaveCSS("font-weight", "700");
    await expect(body.getByRole("link").first()).toHaveCSS("text-decoration-line", "none");
    await expect(body.locator(".workforce-overview-days").first()).toHaveCSS("font-weight", "700");
    await expect(footer.getByRole("rowheader")).toHaveCSS("font-weight", "400");
    await expect(footer.getByRole("cell").first()).toHaveCSS("font-weight", "600");
    await expect(labour.locator("dt")).toHaveText(["Total labour", "Recorded days", "Avg. per recorded day"]);
    await expect(stats).toHaveText(["33 person-days", "5 days", "6.6 people"]);
    expect(await stats.evaluateAll(figures => figures.every(figure => {
      const [value, unit] = figure.querySelector(".summary-measure")!.children;
      return unit.getBoundingClientRect().top < value.getBoundingClientRect().bottom;
    }))).toBe(true);
    await expect(table.getByRole("columnheader", { name: "Present (days)" })).toHaveCSS("text-align", "right");
    await expect(footer.getByRole("cell").last()).toHaveCSS("text-align", "right");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const screenshot = testInfo.outputPath("workforce.png");
    await page.screenshot({ path: screenshot, fullPage: true, animations: "disabled" });
    await testInfo.attach(`workforce-${width}`, { path: screenshot, contentType: "image/png" });

    const from = days[4], to = days[6];
    await chooseCustomPeriod(page, from, to);
    await expect(footer.getByRole("cell")).toHaveText(["15", "0"]);
    await expect(stats).toHaveText(["0 person-days", "1 day", "0 people"]);
    const period = `period=Custom&from=${from}&to=${to}`;
    const reportSite = "&reportSite=project-demo";
    await body.getByRole("row").filter({ hasText: "Ananya Reddy" }).getByRole("cell").last().click({ force: true });
    await expect(page).toHaveURL(`/attendance?${period}&employeeId=${employeeId}${reportSite}`);
    await expect(page.getByRole("status").filter({ hasText: "Employee:" })).toContainText("Ananya Reddy");
    await page.goBack();
    await attendance.getByRole("link", { name: "Employee attendance" }).click();
    await expect(page).toHaveURL(`/attendance?${period}${reportSite}`);
    await expect(page.getByRole("heading", { level: 1, name: "Daily Attendance" })).toBeVisible();
    await page.goBack();
    await labour.getByRole("link", { name: "Labour", exact: true }).click();
    await expect(page).toHaveURL(`/labour?${period}${reportSite}`);
    await expect(page.getByRole("heading", { level: 1, name: "Labour Count / Day" })).toBeVisible();
    await page.goBack();

    await chooseCustomPeriod(page, today(), today());
    await expect(table).toContainText("No attendance recorded in this period.");
    await expect(footer.getByRole("cell")).toHaveText(["0", "0"]);
    await expect(stats).toHaveText(["0 person-days", "0 days", "—"]);
    await page.reload();
    await expect(stats).toHaveText(["0 person-days", "0 days", "—"]);
    expect(await descriptionStyle(workforceDescription, description)).toEqual(summaryStyle);

    await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "dark"));
    await page.goto("/tracking-groups/Machinery");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const darkSummaryStyle = await descriptionStyle(page.locator(".group-summary-page .page-heading p"), "Usage and diesel summary.");
    await page.goto(overviewPath);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await descriptionStyle(workforceDescription, description)).toEqual(darkSummaryStyle);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
