import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { dashboardReportHref, dailyRecordHref } from "../../src/lib/daily-report-navigation";
import trackingCatalog from "../../src/lib/default-tracking-catalog.json" with { type: "json" };
import { businessDay } from "../../src/lib/entry-edit-window";
import { displayDate, shiftDay } from "../../src/lib/format";
import type { Database } from "../../src/lib/supabase/database.types";
import { login, setReportingPreset } from "./helpers";
import { createConfirmedLocalUser, createLocalOwnerFixture, seedLocalLegacyStartDate } from "./local-owner-fixture";

test("saved attendance returns to the originating Dashboard or register", async ({ page }, info) => {
  expect(new URL(info.project.use.baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await login(page);
  const site = page.getByRole("combobox", { name: "Current project" });
  const siteId = await site.inputValue();
  const card = page.locator(".dashboard-daily-report--overview");
  const picker = card.getByLabel("Choose report date");
  const day = shiftDay(await picker.inputValue(), -2);
  await picker.fill(day);
  await setReportingPreset(page, "30 days");
  const period = page.getByRole("button", { name: /^Site standing date range:/ });
  await expect(period).toHaveText(/^Last 30 days/);
  const periodLabel = await period.innerText();
  const dashboard = page.url();

  for (const [link, status, exit] of [
    [/^View attendance$/, null, "Close"],
    [/^Employees present:/, "Present", "Back to Dashboard"],
    [/^Employees absent:/, "Absent", "Close"],
  ] as const) {
    const shortcut = card.getByRole("link", { name: link });
    await shortcut.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 120));
    const scroll = await page.evaluate(() => window.scrollY);
    expect(scroll).toBeGreaterThan(0);
    await shortcut.click();
    await expect(page.locator(".attendance-day-view h2")).toHaveText(displayDate(day));
    if (status) await expect(page.locator(".attendance-employee-filter")).toContainText(`Attendance: ${status}`);
    if (status === "Absent") await page.getByRole("button", { name: "Show full attendance" }).click();
    await page.getByRole("button", { name: exit, exact: true }).click();
    await expect(page).toHaveURL(dashboard);
    await expect(site).toHaveValue(siteId);
    await expect(picker).toHaveValue(day);
    await expect(period).toHaveText(periodLabel);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
  }

  await page.goto("/attendance");
  await setReportingPreset(page, "7 days");
  const row = page.locator(".attendance-days-table tbody tr").filter({ hasText: displayDate(day) });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "View record" }).click();
  await expect(page.getByRole("button", { name: "Back to records" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page).toHaveURL(/\/attendance$/);
  await expect(row).toBeVisible();
});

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
  const labour = workforce.getByRole("button", { name: "Record labour count", exact: true });
  const viewLabour = workforce.getByRole("link", { name: "View labour count", exact: true });
  const reportPath = dashboardReportHref(siteId, day);
  await page.goto(reportPath);
  await expect(labour).toHaveAttribute("aria-haspopup", "dialog");
  await expect(viewLabour).toHaveCount(0);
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
  await expect(labour).toHaveCount(0);
  await expect(viewLabour).toHaveAttribute("href", dailyRecordHref("/labour", siteId, day, { viewDate: day }));
  await expect(saved).toHaveAttribute("href", (await viewLabour.getAttribute("href"))!);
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
  const tabKey = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  await page.keyboard.press(tabKey);
  await expect(viewLabour).toBeFocused();
  await page.keyboard.press(tabKey);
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
  const staff = await createConfirmedLocalUser(admin, { email: staffEmail, password, user_metadata: { full_name: "Workforce QA viewer" } });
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
    await expect(staffWorkforce.getByRole("button", { name: "Record labour count", exact: true })).toHaveCount(0);
    await staffWorkforce.getByRole("link", { name: "Employees present: 1", exact: true }).getByText("Employees present", { exact: true }).tap();
    await staffPage.getByRole("button", { name: "View attendance for QA surveyor", exact: true }).click();
    await expect(staffPage.getByRole("dialog").getByText("Saved surveyor note", { exact: true })).toBeVisible();
    await expect(staffPage.getByRole("dialog").getByRole("button", { name: "Edit record" })).toHaveCount(0);
    await staffPage.goto(reportPath);
    await staffWorkforce.getByRole("link", { name: "View labour count", exact: true }).tap();
    await expect(staffPage.getByRole("dialog")).toContainText("No crew scheduled");
    await expect(staffPage.getByRole("dialog").getByRole("button", { name: /Edit/ })).toHaveCount(0);
    expect((await owner.from("project_memberships").update({ tracking_metric_ids: ["labour"] })
      .eq("profile_id", staff.data.user!.id).eq("project_id", siteId)).error).toBeNull();
    await staffPage.goto(dashboardReportHref(siteId, today));
    await expect(staffWorkforce.getByRole("button", { name: "Record labour count", exact: true })).toBeVisible();
    await staffPage.goto(dashboardReportHref(siteId, shiftDay(today, -3)));
    await expect(staffWorkforce.getByLabel("No labour count recorded")).toHaveText("—");
    await expect(staffWorkforce.getByRole("button", { name: "Record labour count", exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("Dashboard recording shortcuts save in place and keep the originating view", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1100, height: 620 });
  const { email, password, organizationId, siteId } = await createLocalOwnerFixture(page, "In-place shortcut QA");
  const owner = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();
  const scope = { organization_id: organizationId, project_id: siteId };
  expect((await owner.from("technical_employees").insert({ ...scope, name: "Shortcut surveyor", designation: "Engineer" })).error).toBeNull();
  expect((await owner.from("machines").insert({ ...scope, name: "Shortcut crane", type: "Crane", meter_unit: "Hours" })).error).toBeNull();
  const day = shiftDay(businessDay(), -1);
  await page.goto(dashboardReportHref(siteId, day));
  const standingPeriod = page.getByRole("button", { name: /^Site standing date range:/i });
  await standingPeriod.click();
  await page.getByRole("menuitem", { name: "7 days", exact: true }).click();
  const period = await standingPeriod.getAttribute("aria-label");
  const card = page.getByRole("region", { name: "On site", exact: true });
  const reportHeading = card.getByRole("heading", { level: 1 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(reportHeading).toHaveCSS("font-size", "25px");
  await expect(reportHeading).toHaveCSS("font-weight", "600");
  await expect(reportHeading).toHaveCSS("line-height", "32.5px");
  const labourButton = card.getByRole("button", { name: "Record labour count", exact: true });
  await expect(labourButton).toBeVisible();
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(card.locator(".daily-report-workforce-actions button")).toHaveText(["Mark attendance", "Record labour count"]);
    await expect(card.locator(".daily-report-section-heading button.summary-compact-action")).toHaveText([
      "Mark attendance", "Record labour count", "Record usage", "Add diary note",
    ]);
    expect(await card.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(await card.evaluate(element => element.clientWidth + 1));
    const metrics = await card.locator(".daily-report-workforce-row").evaluateAll(rows => rows.map(row => {
      const label = row.firstElementChild!.getBoundingClientRect();
      const value = row.querySelector(".summary-measure")!.getBoundingClientRect();
      return Math.round(value.top - label.bottom);
    }));
    expect(metrics).toEqual([7, 7, 7]);
  }
  await page.setViewportSize({ width: 1100, height: 620 });
  const location = page.url();
  const navigation = await page.evaluate(() => performance.timeOrigin);
  const open = async (label: string) => {
    const shortcut = card.getByRole("button", { name: label, exact: true });
    // A shortcut can be in the viewport but behind the pinned Workspace bar.
    // Measure the position from which it is actually clickable.
    await shortcut.evaluate(button => button.scrollIntoView({ block: "center", behavior: "instant" }));
    await shortcut.click({ trial: true });
    const scroll = await page.evaluate(() => window.scrollY);
    await shortcut.click();
    await expect(page).toHaveURL(location);
    const dialog = page.getByRole("dialog").filter({ has: page.locator(".modal-heading") });
    await expect(dialog.locator('input[type="date"]')).toHaveValue(day);
    return { dialog, scroll, shortcut };
  };
  const verifyView = async (scroll: number) => {
    await expect(page).toHaveURL(location);
    await expect(card.getByLabel("Choose report date")).toHaveValue(day);
    await expect(page.getByRole("combobox", { name: "Current project" })).toHaveValue(siteId);
    await expect(standingPeriod).toHaveAttribute("aria-label", period!);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(navigation);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
  };

  const attendance = await open("Mark attendance");
  expect(attendance.scroll).toBeGreaterThan(0);
  await attendance.dialog.getByRole("group", { name: "Attendance for Shortcut surveyor" }).getByRole("button", { name: "Present" }).click();
  await attendance.dialog.getByRole("button", { name: "Save attendance", exact: true }).click();
  await expect(attendance.dialog).toBeHidden();
  await expect(card.getByRole("link", { name: "Employees present: 1" })).toBeVisible();
  await verifyView(attendance.scroll);

  const labour = await open("Record labour count");
  await labour.dialog.getByLabel("Zone 1 description").fill("Shortcut crew");
  await labour.dialog.getByLabel("Zone 1 labourers").fill("7");
  await labour.dialog.getByRole("button", { name: "Save record" }).click();
  await expect(labour.dialog).toBeHidden();
  await expect(card.getByRole("link", { name: "Labourers: 7" })).toBeVisible();
  await verifyView(labour.scroll);

  const machinery = await open("Record usage");
  await machinery.dialog.getByRole("combobox", { name: /^Machine/ }).selectOption({ label: "Shortcut crane" });
  await machinery.dialog.getByRole("spinbutton", { name: /^Opening meter/ }).fill("10");
  await machinery.dialog.getByRole("spinbutton", { name: /^Closing meter/ }).fill("12");
  await machinery.dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(machinery.dialog).toBeHidden();
  await expect(card.getByRole("link", { name: "View usage sheet", exact: true })).toBeVisible();
  await expect(card.getByRole("row").filter({ hasText: "Shortcut crane" })).toContainText("2");
  await verifyView(machinery.scroll);

  const cancelled = await open("Add diary note");
  await cancelled.dialog.getByRole("textbox", { name: "Work 1" }).fill("Discard this draft");
  await cancelled.dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  const discard = page.getByRole("alertdialog");
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Keep editing" }).click();
  await expect(discard).toBeHidden();
  await expect(cancelled.dialog.getByRole("textbox", { name: "Work 1" })).toHaveValue("Discard this draft");
  await cancelled.dialog.getByRole("button", { name: "Close", exact: true }).click();
  await discard.getByRole("button", { name: "Discard changes" }).click();
  await expect(cancelled.dialog).toBeHidden();
  await expect(cancelled.shortcut).toBeFocused();
  await verifyView(cancelled.scroll);

  const diary = await open("Add diary note");
  const work = diary.dialog.getByRole("textbox", { name: "Work 1" });
  await expect(work).toBeEmpty();
  await work.fill("Synthetic shortcut diary entry");
  const entries = "**/rest/v1/default_tracking_entries*";
  await page.route(entries, route => route.request().method() === "POST"
    ? route.fulfill({ status: 500, json: { message: "Simulated diary save failure" } }) : route.continue());
  await diary.dialog.getByRole("button", { name: "Save record" }).click();
  await expect(diary.dialog.getByRole("alert")).toContainText("Simulated diary save failure");
  await expect(work).toHaveValue("Synthetic shortcut diary entry");
  await expect(page).toHaveURL(location);
  await page.unroute(entries);
  await diary.dialog.getByRole("button", { name: "Save record" }).click();
  await expect(diary.dialog).toBeHidden();
  await expect(card.getByText("Synthetic shortcut diary entry")).toBeVisible();
  await verifyView(diary.scroll);

  for (const [link, path, saved] of [
    ["View attendance", "/attendance", "Shortcut surveyor"],
    ["Labourers: 7", "/labour", "Shortcut crew"],
    ["View usage sheet", "/daily-machinery-usage", "Shortcut crane"],
    ["View diary entry", "/daily-work-notes", "Synthetic shortcut diary entry"],
  ]) {
    await card.getByRole("link", { name: link, exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === path);
    const detail = path === "/attendance" ? page.locator(".attendance-day-view") : page.getByRole("dialog");
    await expect(detail).toContainText(saved);
    await page.goto(location);
  }

  const today = businessDay();
  const standaloneUrl = dashboardReportHref(siteId, today, "/on-site");
  await page.goto(standaloneUrl);
  const onSite = page.getByRole("region", { name: "On site", exact: true });
  await onSite.getByRole("button", { name: "Record labour count", exact: true }).click();
  const onSiteLabour = page.getByRole("dialog", { name: /Labour Count/ });
  await expect(onSiteLabour.locator('input[type="date"]')).toHaveValue(today);
  await onSiteLabour.getByLabel("Zone 1 description").fill("Standalone crew");
  await onSiteLabour.getByLabel("Zone 1 labourers").fill("4");
  await onSiteLabour.getByRole("button", { name: "Save record" }).click();
  await expect(onSite.getByRole("link", { name: "Labourers: 4" })).toBeVisible();
  await expect(onSite.getByRole("link", { name: "View labour count", exact: true }))
    .toHaveAttribute("href", dailyRecordHref("/labour", siteId, today, { viewDate: today }));
  await onSite.getByRole("button", { name: "Add diary note", exact: true }).click();
  const onSiteDiary = page.getByRole("dialog", { name: "Add Work Diary" });
  await onSiteDiary.getByRole("textbox", { name: "Work 1" }).fill("Standalone diary test");
  await onSiteDiary.getByRole("button", { name: "Save record" }).click();
  await expect(onSite.getByText("Standalone diary test")).toBeVisible();
  await expect(page).toHaveURL(standaloneUrl);

  await page.goto("/my-sites");
  await page.getByRole("button", { name: "Manage site: In-place shortcut QA sample site" }).click();
  await page.getByRole("menuitem", { name: "Complete site" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Complete site" }).click();
  await page.getByRole("tab", { name: "Completed 1" }).click();
  await page.getByRole("link", { name: "View history" }).click();
  const emptyDay = shiftDay(day, -1);
  await expect(page).toHaveURL(/\/dashboard(?:\?|$)/);
  await page.getByLabel("Choose report date").fill(emptyDay);
  const history = page.getByRole("region", { name: "On site", exact: true });
  await expect(history.getByText("No machinery usage recorded for this day.")).toBeVisible();
  for (const name of ["Mark attendance", "Record labour count", "Record usage", "Add diary note"]) {
    await expect(history.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
});
