import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { dashboardReportHref, dailyRecordHref } from "../../src/lib/daily-report-navigation";
import trackingCatalog from "../../src/lib/default-tracking-catalog.json" with { type: "json" };
import { businessDay } from "../../src/lib/entry-edit-window";
import { displayDate, shiftDay } from "../../src/lib/format";
import type { Database } from "../../src/lib/supabase/database.types";
import { createLocalOwnerFixture, seedLocalLegacyStartDate } from "./local-owner-fixture";

async function verifyFilteredAttendanceAlignment(page: Page, status: "Present" | "Absent", info: TestInfo) {
  const card = page.locator(".attendance-day-view");
  const filter = page.locator(".attendance-employee-filter").filter({ hasText: `Attendance: ${status}` });
  const nameButtons = card.getByRole("button", { name: /^View attendance for / });
  const fullButton = filter.getByRole("button", { name: "Show full attendance", exact: true });
  const previousViewport = page.viewportSize()!;

  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => localStorage.setItem("constat.appearance.v1", value), theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(nameButtons.first()).toBeVisible();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(fullButton).toHaveCSS("margin-top", "0px");
      const filterOffset = await filter.evaluate(element => {
        const label = element.querySelector("span[role='status']")!.getBoundingClientRect();
        const button = element.querySelector("button")!.getBoundingClientRect();
        return Math.abs((label.top + label.bottom - button.top - button.bottom) / 2);
      });
      expect(filterOffset).toBeLessThanOrEqual(1);

      const rows = await nameButtons.evaluateAll(buttons => buttons.map(button => {
        const name = button.getBoundingClientRect();
        const row = button.closest("tr")!.getBoundingClientRect();
        const center = (bounds: DOMRect) => (bounds.top + bounds.bottom) / 2;
        const offsets = Array.from(button.closest("tr")!.querySelectorAll("td"), cell => {
          const text = document.createRange();
          text.selectNodeContents(cell);
          return Math.abs(center(name) - center(text.getBoundingClientRect()));
        });
        return {
          marginTop: getComputedStyle(button).marginTop,
          weight: Number(getComputedStyle(button).fontWeight),
          offset: Math.max(Math.abs(center(name) - center(row)), ...offsets),
        };
      }));
      for (const row of rows) {
        expect(row.marginTop).toBe("0px");
        expect(row.weight).toBeGreaterThanOrEqual(600);
        expect(row.offset).toBeLessThanOrEqual(2);
      }
      expect(await card.evaluate(element =>
        element.querySelector("thead")!.getBoundingClientRect().top - element.querySelector("h2")!.getBoundingClientRect().bottom,
      )).toBeGreaterThanOrEqual(8);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.locator(".attendance-page").screenshot({ path: info.outputPath(`attendance-${status.toLowerCase()}-${theme}-${width}.png`) });
    }
  }

  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "light"));
  await page.setViewportSize(previousViewport);
  await page.reload();
  await expect(nameButtons.first()).toBeVisible();
}

test("Dashboard workforce shortcuts keep the selected site's day and permissions", async ({ page, browser, browserName }, info) => {
  test.setTimeout(90_000);
  const { admin, email, password, organizationId, ownerId, siteId } = await createLocalOwnerFixture(page, "Workforce shortcuts QA");
  await expect(page.getByRole("heading", { name: "Today on site", exact: true })).toBeVisible();
  const client = () => createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const owner = client();
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();
  const today = businessDay();
  const day = shiftDay(today, -1);
  const { data: people, error: peopleError } = await owner.from("technical_employees").insert(
    ["QA surveyor", "QA operator"].map(name => ({ organization_id: organizationId, project_id: siteId, name, designation: "Engineer" })),
  ).select("id,name");
  expect(peopleError).toBeNull();
  const surveyor = people!.find(person => person.name === "QA surveyor")!;
  const operator = people!.find(person => person.name === "QA operator")!;
  for (const date of [today, day]) {
    const snapshot = await owner.rpc("read_technical_attendance_day", { target_project_id: siteId, target_date: date });
    expect(snapshot.error).toBeNull();
    expect((await owner.rpc("save_web_technical_attendance_day", {
      target_project_id: siteId, target_date: date,
      expected_revision: (snapshot.data as { revision: string }).revision, target_submission_id: crypto.randomUUID(),
      attendance_entries: [
        { employee_id: surveyor.id, status: "present", notes: "Saved surveyor note" },
        { employee_id: operator.id, status: date === today ? "absent" : "present", notes: "Saved operator note" },
      ],
    })).error).toBeNull();
  }
  const { data: other, error: otherError } = await admin.from("projects").insert({
    organization_id: organizationId, name: "Second workforce QA site", site_name: "Second workforce QA site",
    location: "Disposable local", requires_payment: false, created_by: ownerId,
  }).select("id").single();
  expect(otherError).toBeNull();
  seedLocalLegacyStartDate(other!.id);
  expect((await owner.from("default_tracking_entries").insert({
    id: crypto.randomUUID(), organization_id: organizationId, project_id: other!.id, record_date: day, metric_id: "labour",
    definition: { id: "labour", name: "Labour Count / Day", group: "Attendance", version: 1,
      description: trackingCatalog.labour.description, parameters: trackingCatalog.labour.parameters },
    field_values: { date: day, count: "9" },
  })).error).toBeNull();

  const report = page.locator(".dashboard-daily-report--overview");
  const reportDate = report.locator('input[aria-label="Choose report date"]');
  const workforce = report.getByRole("region", { name: "Workforce attendance", exact: true });
  const labour = workforce.getByRole("link", { name: "Record labour count", exact: true });
  const reportPath = dashboardReportHref(siteId, day);
  await page.goto(reportPath);
  await expect(labour).toHaveAttribute("href", dailyRecordHref("/labour", siteId, day, { record: "new", reportReturn: "dashboard" }));
  await expect(workforce.getByLabel("No labour count recorded")).toHaveText("—");
  await report.screenshot({ path: info.outputPath("workforce-before-1440.png") });
  await labour.click();
  const form = page.getByRole("dialog", { name: /Labour Count/ });
  await expect(form.locator('input[type="date"]')).toHaveValue(day);
  await form.getByLabel("Zone 1 description").fill("No crew scheduled");
  await form.getByLabel("Zone 1 labourers").fill("0");
  await form.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/dashboard" && url.searchParams.get("reportSite") === siteId && url.searchParams.get("reportDate") === day);
  await expect(reportDate).toHaveValue(day);
  const saved = workforce.getByRole("link", { name: "Labourers: 0", exact: true });
  await expect(saved).toBeVisible();
  const { data: labourRows, error: labourError } = await owner.from("labour_attendance")
    .select("project_id,record_date,labour_count").eq("project_id", siteId);
  expect(labourError).toBeNull();
  expect(labourRows).toEqual([{ project_id: siteId, record_date: day, labour_count: 0 }]);

  const present = workforce.getByRole("link", { name: "Employees present: 2", exact: true });
  const presentLabel = present.getByText("Employees present", { exact: true });
  await expect(present).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await presentLabel.hover();
  const highlight = await present.evaluate(row => getComputedStyle(row).backgroundColor);
  expect(highlight).not.toBe("rgba(0, 0, 0, 0)");
  await expect(present.locator("strong")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await report.screenshot({ path: info.outputPath("workforce-hover-1440.png") });
  await workforce.getByRole("heading", { name: "Workforce attendance" }).hover();
  await workforce.getByRole("link", { name: "View attendance", exact: true }).focus();
  await page.keyboard.press(browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab");
  await expect(present).toBeFocused();
  await expect(present).toHaveCSS("background-color", highlight);
  await presentLabel.click();
  await expect(page).toHaveURL(url => url.pathname === "/attendance" && url.searchParams.get("viewDate") === day && url.searchParams.get("attendanceStatus") === "Present");
  await page.goto(reportPath);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(workforce.getByRole("link", { name: "Employees absent: 0", exact: true })).toBeVisible();
  await report.screenshot({ path: info.outputPath("workforce-after-390.png") });
  await saved.getByText("Labourers", { exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/labour" && url.searchParams.get("from") === day && url.searchParams.get("to") === day);
  await expect(page.getByRole("dialog").getByText("Total labourers", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog").getByText("No crew scheduled", { exact: false })).toBeVisible();
  await page.goto(reportPath);
  await workforce.getByRole("link", { name: "Employees absent: 0", exact: true }).click();
  await expect(page.getByText("No employees marked absent.", { exact: true })).toBeVisible();
  await page.goto(dashboardReportHref(siteId, today));
  await workforce.getByRole("link", { name: "Employees present: 1", exact: true }).click();
  const employees = page.getByRole("region", { name: "Employee attendance", exact: true });
  await expect(employees.getByRole("rowheader")).toHaveText(["QA surveyor"]);
  await verifyFilteredAttendanceAlignment(page, "Present", info);
  await employees.getByRole("button", { name: "View attendance for QA surveyor", exact: true }).click();
  const entry = page.getByRole("dialog", { name: `QA surveyor · ${displayDate(today)}` });
  await expect(entry.getByText("Saved surveyor note", { exact: true })).toBeVisible();
  await entry.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(employees.getByRole("rowheader")).toHaveText(["QA surveyor"]);
  await page.getByRole("button", { name: "Show full attendance", exact: true }).click();
  await expect(employees.getByRole("rowheader")).toHaveCount(2);
  await page.goto(dashboardReportHref(siteId, today));
  await workforce.getByRole("link", { name: "Employees absent: 1", exact: true }).click();
  await expect(employees.getByRole("rowheader")).toHaveText(["QA operator"]);
  await verifyFilteredAttendanceAlignment(page, "Absent", info);
  await employees.getByRole("button", { name: "View attendance for QA operator", exact: true }).click();
  const absentEntry = page.getByRole("dialog", { name: `QA operator · ${displayDate(today)}` });
  await absentEntry.getByRole("button", { name: "Edit record", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit attendance · QA operator", exact: true });
  await edit.getByRole("textbox", { name: "Notes", exact: true }).fill("Updated operator note");
  await edit.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(absentEntry.getByText("Updated operator note", { exact: true })).toBeVisible();
  await absentEntry.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(employees.getByRole("rowheader")).toHaveText(["QA operator"]);
  await page.goto(dashboardReportHref(siteId, today));
  await workforce.getByRole("link", { name: "View attendance", exact: true }).click();
  await expect(employees.getByRole("rowheader")).toHaveCount(2);

  await page.goto(reportPath);
  await page.getByRole("combobox", { name: "Current project", exact: true }).selectOption(other!.id);
  await reportDate.fill(day);
  await expect(workforce.getByRole("link", { name: "Labourers: 9", exact: true })).toHaveAttribute("href", dailyRecordHref("/labour", other!.id, day, { viewDate: day }));
  await expect(workforce.getByRole("link", { name: /Employees (present|absent):/ })).toHaveCount(0);
  await workforce.getByRole("link", { name: "Labourers: 9", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("Total labourers", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog").getByText("9", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog").locator(".labour-zone-detail")).toHaveCount(0);
  await page.goto(dashboardReportHref(other!.id, today));
  await labour.click();
  await expect(form.locator('input[type="date"]')).toHaveValue(today);
  await form.getByLabel("Zone 1 description").fill("Blasting team");
  await form.getByLabel("Zone 1 labourers").fill("5");
  await form.getByRole("button", { name: "Add zone", exact: true }).click();
  await form.getByLabel("Zone 2 description").fill("Centering team");
  await form.getByLabel("Zone 2 labourers").fill("10");
  await form.getByRole("button", { name: "Add zone", exact: true }).click();
  await form.getByRole("button", { name: "Remove zone 3", exact: true }).click();
  await expect(form.locator("output")).toHaveText("15");
  await form.screenshot({ path: info.outputPath("labour-zones-form.png") });
  await form.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/dashboard" && url.searchParams.get("reportSite") === other!.id && url.searchParams.get("reportDate") === today);
  await workforce.getByRole("link", { name: "Labourers: 15", exact: true }).click();
  const breakdown = page.getByRole("dialog");
  await expect(breakdown.locator(".labour-zone-detail")).toHaveText([/Blasting team.*Zone 1.*5 people/, /Centering team.*Zone 2.*10 people/]);
  await breakdown.screenshot({ path: info.outputPath("labour-zones-detail.png") });

  const staffEmail = `workforce-shortcuts-${crypto.randomUUID()}@example.test`;
  const invite = await owner.rpc("create_employee_invitation", { target_email: staffEmail, target_organization_id: organizationId });
  expect(invite.error).toBeNull();
  const staff = await admin.auth.admin.createUser({ email: staffEmail, password, email_confirm: true, user_metadata: { full_name: "Workforce QA viewer" } });
  expect(staff.error).toBeNull();
  const viewer = client();
  expect((await viewer.auth.signInWithPassword({ email: staffEmail, password })).error).toBeNull();
  const membership = await viewer.rpc("accept_employee_invitation", { invitation_code: invite.data! });
  expect(membership.error).toBeNull();
  expect((await owner.rpc("approve_employee_membership", { target_membership_id: membership.data!, target_project_ids: [siteId] })).error).toBeNull();
  expect((await owner.rpc("set_employee_summary_access", { target_membership_id: membership.data!, enabled: true })).error).toBeNull();
  expect((await owner.from("project_memberships").update({ tracking_view_metric_ids: ["attendance", "labour"], tracking_metric_ids: [] })
    .eq("profile_id", staff.data.user!.id).eq("project_id", siteId)).error).toBeNull();
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const staffPage = await context.newPage();
    await staffPage.goto("/login");
    await staffPage.getByRole("textbox", { name: /Email Address/ }).fill(staffEmail);
    await staffPage.locator('input[name="password"]').fill(password);
    await staffPage.getByRole("button", { name: "Login", exact: true }).click();
    await expect(staffPage.getByRole("heading", { name: /^(Today on site|On site)$/ })).toBeVisible();
    await staffPage.goto(dashboardReportHref(siteId, today));
    const staffWorkforce = staffPage.getByRole("region", { name: "Workforce attendance", exact: true });
    await expect(staffWorkforce.getByLabel("No labour count recorded")).toHaveText("—");
    await expect(staffWorkforce.getByRole("link", { name: "Record labour count", exact: true })).toHaveCount(0);
    await staffWorkforce.getByRole("link", { name: "Employees present: 1", exact: true }).getByText("Employees present", { exact: true }).tap();
    await staffPage.getByRole("button", { name: "View attendance for QA surveyor", exact: true }).click();
    await expect(staffPage.getByRole("dialog").getByText("Saved surveyor note", { exact: true })).toBeVisible();
    await expect(staffPage.getByRole("dialog").getByRole("button", { name: "Edit record" })).toHaveCount(0);
    expect((await owner.from("project_memberships").update({ tracking_metric_ids: ["labour"] })
      .eq("profile_id", staff.data.user!.id).eq("project_id", siteId)).error).toBeNull();
    await staffPage.goto(dashboardReportHref(siteId, today));
    await expect(staffWorkforce.getByRole("link", { name: "Record labour count", exact: true })).toBeVisible();
    await staffPage.goto(dashboardReportHref(siteId, shiftDay(today, -3)));
    await expect(staffWorkforce.getByLabel("No labour count recorded")).toHaveText("—");
    await expect(staffWorkforce.getByRole("link", { name: "Record labour count", exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
