import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { readFile } from "node:fs/promises";
import { businessDay } from "../../src/lib/entry-edit-window";
import { displayDate, shiftDay } from "../../src/lib/format";
import type { Database } from "../../src/lib/supabase/database.types";
import { createConfirmedLocalUser, createLocalOwnerFixture, seedLocalLegacyStartDate } from "./local-owner-fixture";

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: /Email Address/ }).fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
}

test("registered Employees use the selected day's permitted data and only a Super Admin can grant summaries", async ({ page, browser }, info) => {
  test.setTimeout(100_000);
  const { admin, email, password, organizationId, ownerId, siteId } = await createLocalOwnerFixture(page, "Summary access QA");
  const authenticated = () => createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const owner = authenticated();
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();

  const yesterday = shiftDay(businessDay(), -1);
  const today = businessDay();
  const other = await admin.from("organizations").insert({ name: "Isolated company QA" }).select("id").single();
  expect(other.error).toBeNull();
  const newSites = await admin.from("projects").insert([
    { organization_id: organizationId, name: "Second assigned site", site_name: "Second site", location: "Local", requires_payment: false, created_by: ownerId },
    { organization_id: organizationId, name: "Unassigned site", site_name: "Unassigned", location: "Local", requires_payment: false, created_by: ownerId },
    { organization_id: other.data!.id, name: "Other company site", site_name: "Other company", location: "Local", requires_payment: false },
  ]).select("id, name");
  expect(newSites.error).toBeNull();
  const secondSite = newSites.data!.find(row => row.name === "Second assigned site")!.id;
  seedLocalLegacyStartDate(secondSite);
  const labour = await owner.from("labour_attendance").insert([
    { organization_id: organizationId, project_id: siteId, record_date: yesterday, labour_count: 6, notes: "Separate day" },
    { organization_id: organizationId, project_id: siteId, record_date: today, labour_count: 11, notes: "Site-specific number" },
  ]);
  expect(labour.error).toBeNull();
  const itemId = crypto.randomUUID();
  const fields = [
    { id: "work_sheet_quantity", name: "Quantity executed", dataType: "number", unit: "m³", required: true, showOnDashboard: false },
    { id: "work_sheet_remarks", name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
    { id: "work_sheet_removed", name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
  ];
  expect((await owner.rpc("create_work_item_with_rate", {
    target_project_id: siteId, metric_id: itemId, metric_name: "QA earthwork", metric_description: "",
    metric_parameters: fields, sidebar_group: "Daily Work", metric_status: "active",
    save_mode: "create", expected_updated_at: null, expected_workspace_updated_at: null,
    metric_role: "activity", rate_unit: "m³", rate_amount: 125,
  })).error).toBeNull();
  const workEntry = {
    organization_id: organizationId, project_id: siteId, definition_id: itemId, record_date: today,
    parameter_values: { work_sheet_quantity: "9", work_sheet_remarks: "View-only work record" },
  };
  expect((await owner.from("custom_tracking_entries").insert(workEntry)).error).toBeNull();

  const workerEmail = `summary-${crypto.randomUUID()}@example.test`;
  await page.getByRole("button", { name: "Open account menu" }).click();
  await expect(page.getByRole("dialog", { name: "Summary access QA" }).getByText("Super Admin", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto("/users");
  await page.getByRole("button", { name: "Invite employee", exact: true }).click();
  const invitation = page.getByRole("dialog", { name: "Invite employee" });
  await expect(invitation.getByRole("combobox", { name: "Access level" })).toHaveValue("employee");
  await invitation.getByRole("textbox", { name: /Employee email/ }).fill(workerEmail);
  await invitation.getByRole("button", { name: "Create invitation" }).click();
  const codeInput = invitation.getByRole("textbox", { name: "Invitation code" });
  await expect(codeInput).toHaveValue(/^[a-f\d-]{36}$/i);
  const code = await codeInput.inputValue();
  await invitation.locator("form").getByRole("button", { name: "Close", exact: true }).click();
  const worker = await createConfirmedLocalUser(admin, {
    email: workerEmail, password,
    user_metadata: { full_name: "Summary QA Employee", username: `summary_${crypto.randomUUID().replaceAll("-", "")}`.slice(0, 40) },
  });
  expect(worker.error).toBeNull();
  const workerId = worker.data.user!.id;
  const employee = authenticated();
  expect((await employee.auth.signInWithPassword({ email: workerEmail, password })).error).toBeNull();
  const accepted = await employee.rpc("accept_employee_invitation", { invitation_code: code });
  expect(accepted.error).toBeNull();
  const membershipId = accepted.data!;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByRole("button", { name: "Choose projects" }).click();
  await expect(page.getByRole("combobox", { name: "Access level" })).toHaveValue("employee");
  await page.getByRole("checkbox", { name: "Summary access QA sample site", exact: true }).check();
  await page.getByRole("button", { name: "Approve and assign" }).click();
  const levelButton = page.getByRole("button", { name: "Edit access level for Summary QA Employee" });
  await expect(levelButton).toHaveText("Employee");
  expect((await owner.from("project_memberships").update({
    tracking_view_metric_ids: ["labour", `custom:${itemId}`], tracking_metric_ids: ["labour"], view_work_values: false,
  }).eq("profile_id", workerId).eq("project_id", siteId)).error).toBeNull();

  const staffContext = await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const staff = await staffContext.newPage();
    const operationalReads: string[] = [];
    staff.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (/\/rest\/v1\/(labour_attendance|technical_attendance|default_tracking_entries|custom_tracking_entries|work_item_rate_events|site_issues|dashboard_total_preferences)$/.test(path))
        operationalReads.push(path);
    });
    await staff.addInitScript(({ companyId, projectId, id }) => {
      localStorage.setItem(`constat.workspace.v2.${id}`, JSON.stringify({ companyId, projectId }));
    }, { companyId: organizationId, projectId: siteId, id: workerId });
    await signIn(staff, workerEmail, password);
    const card = staff.getByRole("region", { name: "On site", exact: true });
    await expect(staff).toHaveURL(/\/on-site$/);
    await expect(card).toContainText("11");
    await expect(card.getByText("Labourers", { exact: true })).toBeVisible();
    const dailyShortcut = staff.getByRole("link", { name: "View daily report", exact: true });
    await expect(dailyShortcut).toHaveCount(0);
    await expect(card.getByText("Employees present", { exact: true })).toHaveCount(0);
    await expect(card.getByRole("heading", { name: /Work Diary|Machinery Usage/ })).toHaveCount(0);
    await expect(staff.getByRole("heading", { name: "Site standing" })).toHaveCount(0);
    expect(operationalReads).toEqual([]);
    await staff.getByRole("button", { name: "Open account menu" }).tap();
    const staffAccount = staff.getByRole("dialog", { name: "Summary QA Employee" });
    await expect(staffAccount.getByText("Employee", { exact: true })).toBeVisible();
    await staff.keyboard.press("Escape");
    await card.getByRole("link", { name: "QA earthwork" }).tap();
    await expect(staff.getByRole("heading", { name: "Work Sheet" })).toBeVisible();
    await staff.getByRole("button", { name: `View QA earthwork on ${displayDate(today)}` }).tap();
    const workDetails = staff.getByRole("dialog");
    await expect(workDetails.getByText("View-only work record", { exact: true })).toBeVisible();
    await expect(workDetails.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await staff.keyboard.press("Escape");
    await expect(staff.getByRole("button", { name: "Add entry", exact: true })).toHaveCount(0);
    expect((await employee.from("custom_tracking_entries").insert(workEntry)).error?.code).toBe("42501");
    const backToDay = staff.getByRole("link", { name: "← Daily report", exact: true });
    const onSiteReturn = `/on-site?tab=daily-report&reportSite=${siteId}&reportDate=${today}`;
    await expect(backToDay).toHaveAttribute("href", onSiteReturn);
    await backToDay.tap();
    await expect(card).toContainText("11");
    await staff.getByRole("button", { name: "Previous day" }).click();
    await expect(card).toContainText(displayDate(yesterday));
    await expect(card.getByText("6", { exact: true })).toBeVisible();
    const viewLabour = card.getByRole("link", { name: "View labour records" });
    await expect(viewLabour).toHaveAttribute("href", new RegExp(`reportSite=${siteId}&reportDate=${yesterday}$`));
    await viewLabour.tap();
    await expect(staff.getByRole("heading", { name: "Daily labour count" })).toBeVisible();
    await expect(staff.getByRole("button", { name: "Record labour count" })).toBeVisible();
    await expect(staff.getByText("Separate day", { exact: true })).toBeVisible();
    await expect(staff.getByText("Site-specific number", { exact: true })).toHaveCount(0);
    await staff.getByRole("button", { name: "Open navigation" }).tap();
    const navigation = staff.getByRole("navigation", { name: "Main navigation" });
    await expect(navigation.getByRole("link", { name: "On site", exact: true })).toBeVisible();
    await expect(navigation.getByRole("link", { name: "Dashboard", exact: true })).toHaveCount(0);
    await navigation.getByRole("button", { name: "Workforce", exact: true }).tap();
    await expect(navigation.getByRole("link", { name: "Daily labour count", exact: true })).toBeVisible();
    await expect(staff).toHaveURL(/\/labour\?/);
    const sidebarSearch = navigation.getByRole("searchbox", { name: "Search tracking groups and metrics" });
    await sidebarSearch.fill("Labour");
    await expect(navigation.getByRole("link", { name: "Daily labour count", exact: true })).toHaveAttribute("href", "/labour");
    await expect(navigation.getByRole("link", { name: "Workforce", exact: true })).toHaveCount(0);
    const reportsLink = navigation.getByRole("link", { name: "Reports", exact: true });
    await sidebarSearch.fill("report");
    await expect(reportsLink).toBeVisible();
    await staff.getByRole("button", { name: "Close navigation", exact: true }).tap();

    const origin = new URL(page.url()).origin;
    const api = (id: string, view = "card", date = today) => `${origin}/api/workspace/on-site?siteId=${id}&date=${date}&view=${view}`;
    const direct = (path: string) => staff.request.get(`${origin}${path}`, { maxRedirects: 0 });
    for (const path of ["/dashboard", "/dashboard/totals", "/tracking-groups/Attendance", "/work-activities", "/inventory"]) {
      const denied = await direct(path);
      expect(denied.status(), path).toBe(307);
      expect(new URL(denied.headers().location, origin).pathname).toBe("/on-site");
    }
    const permitted = await staff.request.get(api(siteId));
    expect(permitted.status()).toBe(200);
    expect(permitted.headers()["cache-control"]).toBe("private, no-store");
    expect(await permitted.json()).toMatchObject({ canViewLabour: true, labour: 11, canViewAttendance: false,
      attendance: null, canViewMachinery: false, machinery: [], diary: null });
    expect((await staff.request.get(api(siteId, "report"))).status()).toBe(403);
    await staff.goto("/accounts");
    await expect(staff.getByRole("heading", { name: "Tracking metric unavailable" })).toBeVisible();
    await staff.getByRole("link", { name: "Go to On site", exact: true }).tap();
    await expect(card).toBeVisible();
    expect((await employee.rpc("set_employee_summary_access", { target_membership_id: membershipId, enabled: true })).error?.code).toBe("42501");
    expect((await employee.from("organization_memberships").update({ can_view_summaries: true }).eq("id", membershipId)).error?.code).toBe("42501");
    await staff.goto(`/data?reportSite=${siteId}&reportDate=${yesterday}#reports`);
    const reports = staff.getByRole("combobox", { name: "Report", exact: true });
    await expect(reports.locator("option")).toContainText(["Labour Count / Day", "Work Sheet"]);
    await expect(reports.locator('option[value="daily"]')).toHaveCount(0);
    await reports.selectOption("labour");
    const exportButton = staff.getByRole("button", { name: "Export report" });
    await expect(exportButton).toBeEnabled();
    const csv = staff.waitForEvent("download");
    await exportButton.click();
    const csvText = await readFile((await (await csv).path())!, "utf8");
    expect(csvText).toContain("Site-specific number");
    expect(csvText).toContain("Separate day");
    expect(csvText).not.toContain("QA earthwork");

    const accessRpc = "**/rest/v1/rpc/set_employee_summary_access";
    await page.route(accessRpc, route => route.fulfill({
      status: 403, json: { code: "42501", message: "Access level could not be saved." },
    }));
    await levelButton.click();
    const deniedSave = page.getByRole("dialog", { name: /Access level ·/ });
    await deniedSave.getByRole("combobox", { name: "Access level" }).selectOption("co-admin");
    await deniedSave.getByRole("button", { name: "Save access level" }).click();
    await expect(deniedSave.getByRole("alert")).toHaveText("Access level could not be saved.");
    expect((await employee.rpc("can_view_site_summaries", { target_project_id: siteId })).data).toBe(false);
    await deniedSave.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(levelButton).toHaveText("Employee");
    await page.unroute(accessRpc);

    async function setLevel(level: "employee" | "co-admin") {
      await levelButton.click();
      const dialog = page.getByRole("dialog", { name: /Access level ·/ });
      await dialog.getByRole("combobox", { name: "Access level" }).selectOption(level);
      await dialog.getByRole("button", { name: "Save access level" }).click();
      await expect(levelButton).toHaveText(level === "co-admin" ? "Co-admin" : "Employee");
      await expect(page.getByText("Access level saved.", { exact: true }).last()).toBeVisible();
    }
    await setLevel("co-admin");
    expect((await employee.rpc("can_view_site_summaries", { target_project_id: siteId })).data).toBe(true);
    expect((await employee.from("work_item_rate_events").select("id, rate").eq("project_id", siteId)).data).toEqual([]);
    expect((await employee.rpc("set_employee_summary_access", { target_membership_id: membershipId, enabled: false })).error?.code).toBe("42501");
    for (const id of newSites.data!.filter(row => row.id !== secondSite).map(row => row.id)) {
      expect((await staff.request.get(api(id))).status()).toBe(403);
      expect((await staff.request.get(api(id, "report"))).status()).toBe(403);
    }
    await staff.goto(`/dashboard?reportSite=${siteId}&reportDate=${today}`);
    await expect(staff.getByRole("heading", { name: "Site standing" })).toBeVisible();
    await staff.getByRole("button", { name: "Previous day", exact: true }).tap();
    await expect(dailyShortcut).toHaveAttribute("href", `/data?reportSite=${siteId}&reportDate=${yesterday}#reports`);
    await dailyShortcut.tap();
    await expect(reports).toHaveValue("daily");
    const dailyPreview = staff.getByRole("region", { name: "Report preview" });
    await expect(dailyPreview).toContainText(displayDate(yesterday));
    await expect(dailyPreview).toContainText("Summary access QA sample site");
    await expect(dailyPreview).toContainText("6 workers");
    await expect(dailyPreview).not.toContainText("11 workers");
    await staff.goBack();
    await expect(staff.getByLabel("Choose report date")).toHaveValue(yesterday);
    await staff.getByRole("button", { name: "Open account menu" }).tap();
    await expect(staffAccount.getByText("Co-admin", { exact: true })).toBeVisible();
    await staff.keyboard.press("Escape");
    await expect(staff.getByRole("link", { name: "Daily Expenses" })).toHaveCount(0);
    await expect(staff.getByRole("combobox", { name: "Current project" }).filter({ visible: true }).locator("option")).toHaveCount(1);
    await staff.setViewportSize({ width: 1440, height: 1000 });
    await expect(staff.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Workforce", exact: true }))
      .toHaveAttribute("href", "/tracking-groups/Attendance");
    await staff.goto("/users");
    await expect(staff.getByText("Only a company Super Admin can manage users.")).toBeVisible();
    await expect(staff.getByRole("heading", { name: "User Management" })).toHaveCount(0);
    await staff.goto("/my-sites");
    await expect(staff.getByRole("button", { name: /add site|manage subscription|renew|complete site/i })).toHaveCount(0);
    await staff.setViewportSize({ width: 390, height: 844 });
    await staff.goto("/tracking-groups/Attendance");
    const labourCard = staff.getByRole("region", { name: "Labour", exact: true });
    await expect(labourCard).toContainText("17 person-days");
    await labourCard.getByRole("link", { name: "Labour", exact: true }).tap();
    await expect(staff).toHaveURL(new RegExp(`/labour\\?.*reportSite=${siteId}`));
    const labourRegister = staff.getByRole("region", { name: "Records table" });
    await expect(labourRegister.getByText("Site-specific number", { exact: true })).toBeVisible();
    await labourRegister.getByRole("button", { name: /^View / }).first().tap();
    await expect(staff.getByRole("dialog", { name: /^Labour count/ })).toBeVisible();
    await staff.goBack();
    await expect(labourRegister.getByText("Site-specific number", { exact: true })).toBeVisible();
    await staff.goBack();
    await expect(labourCard).toContainText("17 person-days");
    await expect(staff.getByRole("region", { name: "Employee attendance" })).toHaveCount(0);
    const authorized = await staff.request.get(api(siteId, "report"));
    expect(authorized.status()).toBe(200);
    expect((await authorized.json()).report.sections).toEqual(expect.arrayContaining([{ title: "Labour", columns: ["Measure", "Workers"], rows: [["Labour count", 11]] }]));
    await staff.goto("/data");
    await reports.selectOption("daily");
    await expect(staff.getByRole("region", { name: "Report preview" })).toContainText("11 workers");
    const openedReport = staff.waitForEvent("popup");
    await staff.getByRole("button", { name: "Print / Save as PDF" }).click();
    const printPreview = await openedReport;
    await expect(printPreview.getByRole("heading", { name: "Daily site report", exact: true })).toBeVisible();
    await expect(printPreview.getByRole("heading", { name: "Labour", exact: true })).toBeVisible();
    await expect(printPreview.getByRole("heading", { name: "Employee attendance", exact: true })).toHaveCount(0);
    await printPreview.close();

    await setLevel("employee");
    expect((await staff.request.get(api(siteId, "report"))).status()).toBe(403);
    expect((await direct("/dashboard")).status()).toBe(307);
    // The still-signed-in tab revalidates the daily report on export.
    await staff.getByRole("button", { name: "Print / Save as PDF" }).click();
    await expect(staff.getByText("Report access changed. Choose an available report or site.", { exact: true })).toBeVisible();
    await expect(reports.locator('option[value="daily"]')).toHaveCount(0);
    await staff.goto("/dashboard");
    await expect(staff).toHaveURL(/\/on-site\?access=summary$/);
    await expect(staff.getByText("You don’t have access to that dashboard or summary.", { exact: true })).toBeVisible();
    await expect(card.getByText("Labourers", { exact: true })).toBeVisible();
    await staff.getByRole("button", { name: "Today", exact: true }).tap();
    await expect(card.getByText("11", { exact: true })).toBeVisible();
    await staff.screenshot({ path: info.outputPath("employee-on-site-390.png") });
    await staff.setViewportSize({ width: 320, height: 768 });
    await expect(card.getByRole("button", { name: "Today", exact: true })).toBeInViewport();
    expect(await staff.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await staff.screenshot({ path: info.outputPath("employee-on-site-320.png") });
    await staff.setViewportSize({ width: 390, height: 844 });
    await staff.goto("/data");
    await reports.selectOption("labour");
    await expect(exportButton).toBeEnabled();
    expect((await owner.from("project_memberships").update({
      tracking_view_metric_ids: [`custom:${itemId}`], tracking_metric_ids: [],
    }).eq("profile_id", workerId).eq("project_id", siteId)).error).toBeNull();
    expect((await employee.from("labour_attendance").select("id").eq("project_id", siteId)).data).toEqual([]);
    const afterRevocation = staff.waitForEvent("download", { timeout: 2500 })
      .then(() => "file downloaded", () => "no download");
    await exportButton.click();
    expect(await afterRevocation).toBe("no download");
    await expect(reports.locator('option[value="labour"]')).toHaveCount(0);

    expect((await owner.from("project_memberships").insert({
      organization_id: organizationId, project_id: secondSite, profile_id: workerId, status: "active",
    })).error).toBeNull();
    await staff.goto("/on-site");
    const siteSelect = staff.getByRole("combobox", { name: "Current project" }).filter({ visible: true });
    await siteSelect.selectOption(secondSite);
    await expect(card).toContainText("No tracking access assigned");
    await expect(dailyShortcut).toHaveCount(0);
    await staff.getByRole("button", { name: "Open navigation" }).tap();
    await sidebarSearch.fill("Reports");
    await expect(reportsLink).toHaveCount(0);
    await expect(navigation.getByText("No matching groups or metrics")).toBeVisible();
    await staff.getByRole("button", { name: "Close navigation", exact: true }).tap();
    await expect(card.getByRole("heading", { name: "Work executed today", exact: true })).toHaveCount(0);

    await setLevel("co-admin");
    await siteSelect.selectOption(siteId);
    await staff.goto("/data");
    await reports.selectOption("work-log");
    await expect(exportButton).toBeEnabled();
    expect((await owner.from("project_memberships").update({ status: "revoked" })
      .eq("profile_id", workerId).eq("project_id", siteId)).error).toBeNull();
    expect((await staff.request.get(api(siteId))).status()).toBe(403);
    expect((await staff.request.get(api(siteId, "report"))).status()).toBe(403);
    expect((await direct(`/dashboard?reportSite=${siteId}`)).status()).toBe(307);
    const revokedSiteExport = staff.waitForEvent("download", { timeout: 2500 })
      .then(() => "file downloaded", () => "no download");
    await exportButton.click();
    expect(await revokedSiteExport).toBe("no download");
    await expect(siteSelect).toHaveValue(secondSite);
    await expect(siteSelect.locator(`option[value="${siteId}"]`)).toHaveCount(0);
    await expect(staff.getByText("You don’t have access to any reports for this site.")).toBeVisible();
    await staff.getByRole("button", { name: "Open account menu" }).tap();
    await staffAccount.getByRole("button", { name: "Logout" }).tap();
    await expect(staff).toHaveURL(/\/login$/);
    await signIn(staff, workerEmail, password);
    await expect(staff).toHaveURL(/\/dashboard$/);
    await expect(siteSelect).toHaveValue(secondSite);
    await expect(siteSelect.locator(`option[value="${siteId}"]`)).toHaveCount(0);
  } finally {
    await staffContext.close();
  }
});
