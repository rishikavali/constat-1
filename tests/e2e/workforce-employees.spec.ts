import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";
import type { DefaultMetricOverride } from "../../src/lib/tracking-workspace";
import { setReportingPreset } from "./helpers";

const technical = "QA Technical Engineer";
const nonTechnical = "QA Field Assistant with a Long Employee Name";
const attendanceColumns = ["Sl. No.", "Employee", "Designation", "Category", "Attendance", "Notes"];
const overviewPath = "/tracking-groups/Attendance";

async function addEmployee(page: Page, action: string, name: string, designation: string, code: string) {
  await page.getByRole("button", { name: action, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: action, exact: true });
  await dialog.getByRole("textbox", { name: "Name *", exact: true }).fill(name);
  await dialog.getByRole("textbox", { name: "Designation *", exact: true }).fill(designation);
  await dialog.getByRole("textbox", { name: /^Employee code/ }).fill(code);
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(dialog).toBeHidden();
}

async function noPageOverflow(page: Page, width: number) {
  expect(await page.evaluate(() => Math.max(document.body.scrollWidth, document.documentElement.scrollWidth))).toBeLessThanOrEqual(width);
}

for (const width of [1440, 390, 320]) {
  for (const theme of ["light", "dark"]) {
    test(`employee registers, attendance and roster counts at ${width}px in ${theme}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/demo-login");
      await page.getByRole("button", { name: "Explore as Super Admin" }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
      const date = today();
      const historical = shiftDay(date, -3);
      await page.evaluate(theme => {
        localStorage.setItem("constat.appearance.v1", theme);
        const key = "constat.database.v1";
        const db: Database = JSON.parse(localStorage.getItem(key)!);
        const site = db.projects[0].id;
        db.employees = db.employees.filter(row => row.projectId !== site);
        db.attendance = db.attendance.filter(row => row.projectId !== site);
        localStorage.setItem(key, JSON.stringify(db));
      }, theme);

      await page.goto("/employees");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.getByRole("heading", { name: "Employees", level: 1 })).toBeVisible();
      if (width === 1440) await expect(page.locator(".breadcrumb")).toHaveText(/Workspace\s*Employees/);
      const technicalSection = page.getByRole("region", { name: "Technical employees", exact: true });
      const nonTechnicalSection = page.getByRole("region", { name: "Non-technical employees", exact: true });
      await addEmployee(page, "Add technical employee", technical, "Site Engineer", "QA-TECH");
      await addEmployee(page, "Add non-technical employee", nonTechnical, "Assistant", "QA-NON");
      const employeeColumns = ["Sl. No.", "Employee", "Designation", "Employee code", "Status"];
      await expect(technicalSection.getByRole("columnheader")).toHaveText(employeeColumns);
      await expect(nonTechnicalSection.getByRole("columnheader")).toHaveText(employeeColumns);
      expect(await technicalSection.getByRole("columnheader").evaluateAll(headers => {
        const textBounds = (element: Element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getBoundingClientRect();
        };
        return textBounds(headers[0]).right < textBounds(headers[1]).left;
      })).toBe(true);
      await expect(technicalSection.locator("tbody")).toContainText(technical);
      await expect(nonTechnicalSection.locator("tbody")).toContainText(nonTechnical);
      await expect(technicalSection.locator("tbody")).not.toContainText(nonTechnical);
      await expect(nonTechnicalSection.locator("tbody")).not.toContainText(technical);
      const search = page.getByRole("textbox", { name: "Search employees…" });
      await search.fill("QA-NON");
      await expect(technicalSection).toContainText("No employees match your search.");
      await expect(nonTechnicalSection.locator("tbody")).toContainText(nonTechnical);
      await search.fill("no such employee");
      await expect(technicalSection.getByRole("heading", { level: 2 })).toHaveText("Technical employees");
      await expect(nonTechnicalSection).toContainText("No employees match your search.");
      await search.clear();
      await noPageOverflow(page, width);
      await page.screenshot({ path: testInfo.outputPath("employees.png"), fullPage: true });

      await page.goto("/non-technical-employees?status=active");
      await expect(page).toHaveURL(url => url.pathname === "/employees" &&
        url.searchParams.get("category") === "non-technical" && url.searchParams.get("status") === "active");
      await expect(nonTechnicalSection.locator("tbody")).toContainText(nonTechnical);
      await expect(technicalSection).toContainText("This category is outside the selected filter.");
      await page.getByRole("button", { name: "Clear filter" }).click();
      await expect(technicalSection.locator("tbody")).toContainText(technical);
      if (width !== 1440) await page.getByRole("button", { name: "Open navigation" }).click();
      await page.getByRole("button", { name: "Expand Workforce", exact: true }).click();
      const employeeNav = page.locator(".nav-group").getByRole("link", { name: "Employees", exact: true });
      await expect(employeeNav).toHaveCount(1);
      await expect(employeeNav).toHaveAttribute("aria-current", "page");
      await expect(page.locator(".nav-group").getByRole("link", { name: "Technical Employees", exact: true })).toHaveCount(0);
      await employeeNav.click();

      await page.goto("/attendance?period=Today");
      await page.locator(".register-toolbar").getByRole("button", { name: "Mark attendance" }).click();
      const mark = page.getByRole("dialog", { name: "Mark attendance", exact: true });
      await expect(mark.getByRole("columnheader")).toHaveText(attendanceColumns);
      const techToggle = mark.getByRole("group", { name: `Attendance for ${technical}`, exact: true });
      const nonTechToggle = mark.getByRole("group", { name: `Attendance for ${nonTechnical}`, exact: true });
      await expect(mark.getByRole("button", { pressed: false, name: "Absent", exact: true })).toHaveCount(2);
      await expect(mark.getByRole("button", { pressed: false, name: "Present", exact: true })).toHaveCount(2);
      await techToggle.getByRole("button", { name: "Present" }).press("Space");
      await expect(techToggle.getByRole("button", { name: "Present" })).toHaveAttribute("aria-pressed", "true");
      await mark.getByRole("button", { name: "Mark all present" }).click();
      await nonTechToggle.getByRole("button", { name: "Absent" }).click();
      const selectedFills = await mark.locator(".attendance-toggle button[aria-pressed=true]").evaluateAll(buttons =>
        buttons.map(button => getComputedStyle(button).backgroundColor));
      expect(selectedFills).toEqual(theme === "light" ? ["rgb(229, 245, 233)", "rgb(255, 241, 241)"]
        : ["rgb(14, 40, 27)", "rgb(53, 27, 30)"]);
      await mark.getByRole("textbox", { name: `Notes for ${technical}` }).fill("Checked the site gates.");
      await mark.getByRole("textbox", { name: `Notes for ${nonTechnical}` }).fill("Approved leave.");
      await noPageOverflow(page, width);
      await page.screenshot({ path: testInfo.outputPath("mark-attendance.png") });
      await mark.getByRole("button", { name: "Save attendance" }).click();
      await expect(mark).toBeHidden();

      await page.evaluate(({ name, date, historical }) => {
        const key = "constat.database.v1";
        const db: Database = JSON.parse(localStorage.getItem(key)!);
        const site = db.projects[0].id;
        const person = db.employees.find(row => row.projectId === site && row.name === name)!;
        const saved = db.attendance.find(row => row.projectId === site && row.date === date && row.employeeId === person.id)!;
        db.attendance.push({ ...saved, id: "qa-prior-attendance", date: historical, status: "Present", notes: "Earlier shift." });
        db.employees.push({ ...person, id: "qa-unmarked-person", code: "QA-UNMARKED", name: "QA Unmarked Employee" });
        localStorage.setItem(key, JSON.stringify(db));
      }, { name: nonTechnical, date, historical });
      await page.reload();
      const todayRow = page.locator(".attendance-days-table tbody tr").filter({ hasText: displayDate(date) });
      await expect(todayRow.locator("td").nth(2)).toHaveText("1");
      await expect(todayRow.locator("td").nth(3)).toHaveText("1");
      await todayRow.getByRole("button", { name: "View record" }).press("Enter");
      const detail = page.locator(".attendance-day-view");
      await expect(detail.getByRole("columnheader")).toHaveText(attendanceColumns);
      await expect(detail.locator("tbody th")).toHaveText([technical, nonTechnical, "QA Unmarked Employee"]);
      await expect(detail.locator('tbody [data-table-column="serial"]')).toHaveText(["1", "2", "3"]);
      await expect(detail.locator("tbody .badge")).toHaveText(["Present", "Absent", "Not marked"]);
      await expect(detail.locator("tbody .badge-green")).toHaveText("Present");
      await expect(detail.locator("tbody .badge-red")).toHaveText("Absent");
      await expect(detail.locator("tbody")).toContainText("Approved leave.");
      await expect(detail.locator(".attendance-view-summary dd")).toHaveText(["3", "1", "1", "1"]);
      await noPageOverflow(page, width);
      await page.screenshot({ path: testInfo.outputPath("attendance-details.png"), fullPage: true });

      await page.getByRole("button", { name: "Edit record", exact: true }).click();
      const edit = page.getByRole("dialog", { name: "Edit attendance", exact: true });
      await expect(edit.getByRole("columnheader")).toHaveText(attendanceColumns);
      await expect(edit.getByRole("textbox", { name: `Notes for ${nonTechnical}` })).toHaveValue("Approved leave.");
      await expect(edit.getByRole("group", { name: `Attendance for ${nonTechnical}` })
        .getByRole("button", { name: "Absent" })).toHaveAttribute("aria-pressed", "true");
      await edit.getByRole("button", { name: "Cancel" }).click();
      await expect(edit).toBeHidden();

      await page.goto(overviewPath);
      await setReportingPreset(page, "All time");
      const summary = page.getByRole("region", { name: "Employee attendance", exact: true }).getByRole("table");
      const currentRoster = page.getByRole("region", { name: "Current active employees", exact: true });
      await expect(summary.getByRole("columnheader")).toHaveText(["Sl. No.", "Employee", "Designation", "Category", "Present (days)", "Absent (days)"]);
      await expect(summary.locator("tbody")).toContainText("Site Engineer");
      await expect(summary.locator("tfoot td")).toHaveText(["2", "1"]);
      await expect(currentRoster.locator("dd")).toHaveText(["1", "2", "3"]);
      const range = (await setReportingPreset(page, "Custom"))!;
      await range.getByLabel("From", { exact: true }).fill(date);
      await range.getByLabel("To", { exact: true }).fill(date);
      await range.getByRole("button", { name: "Apply" }).click();
      await expect(summary.locator("tfoot td")).toHaveText(["1", "1"]);
      await expect(currentRoster.locator("dd")).toHaveText(["1", "2", "3"]);
      await expect(currentRoster).toContainText("Current roster · independent of selected period");
      await noPageOverflow(page, width);
      await page.screenshot({ path: testInfo.outputPath("workforce-summary.png"), fullPage: true });

      await currentRoster.getByRole("link", { name: "View active technical employees" }).click();
      await expect(page).toHaveURL(/\/employees\?category=technical&status=active$/);
      await technicalSection.getByRole("button", { name: `View ${technical}` }).press("Enter");
      const person = page.getByRole("dialog", { name: technical, exact: true });
      await person.getByRole("button", { name: "Edit record" }).click();
      const editEmployee = page.getByRole("dialog", { name: "Edit employee", exact: true });
      await editEmployee.getByRole("combobox", { name: /^Status/ }).selectOption("Inactive");
      await editEmployee.getByRole("button", { name: "Save changes" }).click();
      await expect(person).toContainText("Inactive");
      await person.locator(".record-view-actions").getByRole("button", { name: "Close", exact: true }).click();
      await expect(technicalSection).toContainText("No active employees in this category.");
      await page.goto(overviewPath);
      await expect(currentRoster.locator("dd")).toHaveText(["0", "2", "2"]);
      await expect(summary.locator("tbody")).toContainText(technical);
      await currentRoster.getByRole("link", { name: "Current active employees", exact: true }).click();
      await technicalSection.getByRole("button", { name: `View ${technical}` }).press("Enter");
      await person.getByRole("button", { name: "Edit record" }).click();
      await editEmployee.getByRole("combobox", { name: /^Status/ }).selectOption("Active");
      await editEmployee.getByRole("button", { name: "Save changes" }).click();
      await expect(person).toContainText("Active");
      await page.goto(overviewPath);
      await expect(currentRoster.locator("dd")).toHaveText(["1", "2", "3"]);
    });
  }
}

test("unified employee registers preserve original and versioned records", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const db: Database = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!));
  const projectId = db.projects[0].id;
  const config: Pick<DefaultMetricOverride, "description" | "parameters"> =
    JSON.parse(readFileSync("src/lib/default-tracking-catalog.json", "utf8"))["non-technical-employees"];
  const definition: DefaultMetricOverride = {
    id: "non-technical-employees", name: "Non-Technical Employees", group: "Attendance",
    description: config.description, version: 2,
    parameters: config.parameters.map(field => field.id === "designation" ? { ...field, name: "Position" } : field).concat({
      id: "certification", name: "Certification", dataType: "text", unit: "", required: false, showOnDashboard: false,
    }),
  };
  const site = db.trackingWorkspaces.find(row => row.projectId === projectId)!;
  site.defaultMetricOverrides = [...(site.defaultMetricOverrides ?? []), definition];
  db.employees.push({ ...db.employees[0], id: "qa-original", name: "Original team member", employeeType: "Non-Technical" });
  const stamp = new Date().toISOString();
  db.defaultTrackingEntries.push({
    id: "qa-versioned", projectId, metricId: "non-technical-employees", date: today(), definition,
    createdAt: stamp, updatedAt: stamp,
    values: { employeeType: "Non-Technical", name: "Configured team member", designation: "Rigger",
      code: "QA-CONFIG", status: "Active", certification: "Safety training" },
  });
  await page.evaluate(db => localStorage.setItem("constat.database.v1", JSON.stringify(db)), db);
  await page.goto("/employees");
  const section = page.getByRole("region", { name: "Non-technical employees", exact: true });
  await expect(section.locator("tbody")).toContainText("Original team member");
  await section.getByRole("button", { name: "View Configured team member" }).press("Enter");
  const configured = page.getByRole("dialog", { name: "Configured team member" });
  await expect(configured).toContainText("Safety training");
  await configured.getByRole("button", { name: "Edit record" }).click();
  const edit = page.getByRole("dialog", { name: "Edit employee", exact: true });
  await expect(edit.getByRole("textbox", { name: "Position *" })).toHaveValue("Rigger");
  await edit.getByRole("textbox", { name: "Certification" }).fill("Refresher training");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(configured).toContainText("Refresher training");
  await configured.locator(".record-view-actions").getByRole("button", { name: "Close", exact: true }).click();

  await section.getByRole("button", { name: "Add non-technical employee" }).click();
  const add = page.getByRole("dialog", { name: "Add non-technical employee" });
  await add.getByRole("textbox", { name: "Name *", exact: true }).fill("New configured team member");
  await add.getByRole("textbox", { name: "Position *" }).fill("Installer");
  await add.getByRole("textbox", { name: "Certification" }).fill("Equipment training");
  await add.getByRole("button", { name: "Save record" }).click();
  await expect(add).toBeHidden();
  await page.reload();
  await expect(section.locator("tbody")).toContainText("New configured team member");
  await section.getByRole("button", { name: "View New configured team member" }).click();
  await expect(page.getByRole("dialog", { name: "New configured team member" })).toContainText("Equipment training");
  await page.keyboard.press("Escape");

  await section.getByRole("button", { name: "View Original team member" }).click();
  const legacy = page.getByRole("dialog", { name: "Original team member" });
  await legacy.getByRole("button", { name: "Delete record" }).click();
  const confirmation = page.getByRole("alertdialog", { name: "Delete Original team member?" });
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(legacy).toBeVisible();
  await legacy.getByRole("button", { name: "Delete record" }).click();
  await confirmation.getByRole("button", { name: "Delete record" }).click();
  await expect(section.getByRole("button", { name: "View Original team member" })).toHaveCount(0);
  await expect(section.locator("tbody")).toContainText("Configured team member");
});
