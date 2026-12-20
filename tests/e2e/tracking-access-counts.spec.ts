import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { setTrackingPermission, trackingPermissionControl } from "./helpers";
import { createConfirmedLocalUser, createLocalOwnerFixture } from "./local-owner-fixture";

test("Project access reflects saved Co-admin grants and register changes without a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { admin, email, password, organizationId, siteId } = await createLocalOwnerFixture(page, "Site access QA");
  const owner = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();
  const staffId = crypto.randomUUID();
  const staffEmail = `staff-${staffId}@example.test`;
  expect((await admin.from("employee_invitations").insert({
    organization_id: organizationId, invitee_email: staffEmail, expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  })).error).toBeNull();
  const staff = await createConfirmedLocalUser(admin, {
    email: staffEmail, password,
    user_metadata: { full_name: "QA Co-admin", username: `qa_${staffId.replaceAll("-", "")}` },
  });
  expect(staff.error).toBeNull();
  const scope = { organization_id: organizationId, profile_id: staff.data.user!.id };
  expect((await admin.from("organization_memberships").insert({
    ...scope, role: "employee", status: "approved", approved_at: new Date().toISOString(), can_view_summaries: true,
  })).error).toBeNull();
  expect((await owner.from("project_memberships").insert({
    ...scope, project_id: siteId, status: "active", view_work_values: false,
    tracking_view_metric_ids: ["attendance", "labour", "work-sheet-all"], tracking_metric_ids: ["labour"],
  })).error).toBeNull();
  await page.goto("/users");
  const row = page.getByRole("row").filter({ hasText: "QA Co-admin" });
  const checkSummary = async (counts: string, visibility: "visible" | "hidden") => {
    await row.getByRole("button", { name: "Project access", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Project access" });
    const site = dialog.getByRole("checkbox", { name: "Site access QA sample site", exact: true });
    await expect(site).toBeChecked();
    await expect(dialog.getByText(counts, { exact: true })).toBeVisible();
    await expect(dialog.getByText(`Work rates and values ${visibility}`, { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save project access" })).toBeDisabled();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  };
  await checkSummary("1 register editable · 2 view-only", "hidden");
  for (const enabled of [true, false]) {
    await row.getByRole("button", { name: "Tracking access", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Tracking access" });
    await dialog.getByText("More permissions", { exact: true }).click();
    await dialog.getByRole("checkbox", { name: "View work rates and values" }).setChecked(enabled);
    await dialog.getByRole("button", { name: /Workforce.*metrics/ }).click();
    await setTrackingPermission(dialog, "Daily Attendance", enabled ? "View & edit" : "View only");
    await dialog.getByRole("button", { name: "Save tracking access" }).click();
    await expect(dialog).toBeHidden();
    if (!enabled) await page.setViewportSize({ width: 390, height: 844 });
    await checkSummary(enabled ? "2 registers editable · 1 view-only" : "1 register editable · 2 view-only",
      enabled ? "visible" : "hidden");
  }
});

test("one Employees control cycles from Mixed and preserves independent metric grants", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.accounts.v1";
    const accounts = JSON.parse(localStorage.getItem(key)!);
    const assignment = accounts.memberships.find((row: { userId: string }) => row.userId === "user-demo-employee");
    if (!assignment) throw new Error("Missing demo Employee assignment.");
    assignment.trackingViewMetricIds = ["employees", "labour", "work"];
    assignment.trackingMetricIds = ["labour", "work"];
    assignment.viewWorkValues = true;
    localStorage.setItem(key, JSON.stringify(accounts));
  });
  await page.goto("/users");
  await page.getByRole("tab", { name: "Employees" }).click();
  const checkDetails = async (counts: string) => {
    await page.getByRole("button", { name: "View", exact: true }).click();
    const details = page.getByRole("dialog");
    await expect(details.getByText(counts, { exact: true })).toBeVisible();
    await expect(details.getByText("Work rates and values hidden", { exact: true })).toBeVisible();
    await details.getByRole("button", { name: "Close", exact: true }).click();
    await expect(details).toBeHidden();
  };
  await checkDetails("1 register editable · 1 view-only");
  const open = page.getByRole("button", { name: "Tracking access", exact: true });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Tracking access", exact: true });
  await expect(dialog.getByText("Saved access", { exact: true })).toHaveCount(0);
  await expect(dialog.getByText(/grants belong to hidden/)).toHaveCount(0);
  await dialog.getByRole("button", { name: /Work Log.*metrics/ }).click();
  const workGroup = dialog.locator(".tracking-access-group").filter({ has: trackingPermissionControl(page, "Work Sheet") });
  await expect(workGroup.locator(".tracking-access-permission-name")).toHaveText(["Work Sheet", "Work Diary"]);
  await expect(workGroup.getByRole("button", { name: /Customize/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: /Site Operations.*metrics/ }).click();
  await expect(dialog.getByRole("button", { name: "Customize Stores access" })).toHaveCount(0);
  await setTrackingPermission(dialog, "Work Sheet", "View only");
  await setTrackingPermission(dialog, "Stores", "View & edit");
  const save = dialog.getByRole("button", { name: "Save tracking access", exact: true });
  await save.click();
  await expect(dialog).toBeHidden();
  await open.click();
  const workforce = dialog.getByRole("button", { name: /Workforce.*metrics/ });
  await workforce.press("Enter");
  const employees = trackingPermissionControl(dialog, "Employees");
  await page.keyboard.press("Tab");
  await expect(employees).toBeFocused();
  await expect(dialog.getByRole("button", { name: /Customize|^(?:Technical|Non-Technical) Employees access/i })).toHaveCount(0);
  await expect(employees).toHaveAccessibleName("Employees access, Mixed");
  await expect(employees.locator(".lucide-minus")).toBeVisible();
  await employees.press("Space");
  await expect(employees).toHaveAccessibleName("Employees access, View only");
  await expect(employees.locator(".lucide-eye")).toBeVisible();
  await expect(dialog.getByRole("status").filter({ hasText: "Employees, View only." })).toHaveCount(1);
  await employees.press("Enter");
  await expect(employees).toHaveAccessibleName("Employees access, View & edit");
  await expect(employees.locator(".lucide-check")).toBeVisible();
  await employees.click();
  await expect(employees).toHaveAccessibleName("Employees access, No access");
  await expect(employees.locator("svg")).toHaveCount(0);
  await employees.click();
  await expect(employees).toHaveAccessibleName("Employees access, View only");
  await expect(trackingPermissionControl(dialog, "Labour Count / Day")).toHaveAccessibleName("Labour Count / Day access, View & edit");
  await expect(dialog.getByText("More permissions", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("checkbox", { name: "View work rates and values" })).toHaveCount(0);
  await expect(trackingPermissionControl(dialog, "Earlier Daily Work records")).toHaveCount(0);
  await setTrackingPermission(dialog, "Daily Attendance", "View & edit");
  await expect(dialog.getByText("Unsaved changes", { exact: true })).toBeVisible();
  await save.click();
  await expect(dialog).not.toBeVisible();
  await checkDetails("3 registers editable · 2 view-only");
  const storedGrants = await page.evaluate(() => {
    const accounts = JSON.parse(localStorage.getItem("constat.accounts.v1")!);
    const assignment = accounts.memberships.find((row: { userId: string }) => row.userId === "user-demo-employee");
    return { view: assignment.trackingViewMetricIds, edit: assignment.trackingMetricIds };
  });
  expect(storedGrants.view).toContain("work");
  expect(storedGrants.edit).toContain("work");
  await open.click();
  await dialog.getByRole("button", { name: /Workforce.*metrics/ }).click();
  await expect(employees).toHaveAccessibleName("Employees access, View only");
  await expect(trackingPermissionControl(dialog, "Daily Attendance")).toHaveAccessibleName("Daily Attendance access, View & edit");
  await dialog.getByRole("button", { name: /Work Log.*metrics/ }).click();
  await expect(trackingPermissionControl(dialog, "Work Sheet")).toHaveAccessibleName("Work Sheet access, View only");
  await dialog.getByRole("button", { name: /Site Operations.*metrics/ }).click();
  await expect(trackingPermissionControl(dialog, "Stores")).toHaveAccessibleName("Stores access, View & edit");
  await setTrackingPermission(dialog, "Daily Attendance", "View only");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Discard changes", exact: true }).click();
  await open.click();
  await dialog.getByRole("button", { name: /Workforce.*metrics/ }).click();
  await expect(trackingPermissionControl(dialog, "Daily Attendance")).toHaveAccessibleName("Daily Attendance access, View & edit");
});

test("saving tracking access keeps the dialog actions reachable on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const databaseKey = "constat.database.v1";
    const accountsKey = "constat.accounts.v1";
    const database = JSON.parse(localStorage.getItem(databaseKey)!);
    const accounts = JSON.parse(localStorage.getItem(accountsKey)!);
    const first = database.projects[0];
    const assignment = accounts.memberships.find((item: { projectId: string; userId: string }) =>
      item.projectId === first.id && item.userId === "user-demo-employee");
    if (!assignment) throw new Error("The demo employee needs an initial assignment.");
    const secondSiteId = "tracking-access-second-site";
    database.projects.push({ ...first, id: secondSiteId, name: "Second QA site" });
    accounts.memberships.push({ ...assignment, id: "tracking-access-second-assignment", projectId: secondSiteId });
    const completedSiteId = "tracking-access-completed-site";
    database.projects.push({ ...first, id: completedSiteId, name: "Completed QA site", status: "Completed" });
    accounts.memberships.push({ ...assignment, id: "tracking-access-completed-assignment", projectId: completedSiteId });
    localStorage.setItem(databaseKey, JSON.stringify(database));
    localStorage.setItem(accountsKey, JSON.stringify(accounts));
  });
  await page.goto("/users");
  await page.getByRole("tab", { name: "Employees" }).click();
  const trigger = page.getByRole("button", { name: "Tracking access", exact: true });
  const dialog = page.getByRole("dialog", { name: "Tracking access", exact: true });
  const save = dialog.getByRole("button", { name: "Save tracking access", exact: true });
  const changeAttendance = async () => {
    await dialog.getByRole("button", { name: /Workforce.*metrics/ }).click();
    await trackingPermissionControl(dialog, "Daily Attendance").click();
  };

  await trigger.click();
  await changeAttendance();
  await save.click();
  await expect(dialog).toBeHidden();
  const toast = page.getByText("Tracking access saved.", { exact: true });
  await expect(toast).toBeVisible();

  await trigger.click();
  await expect(toast).toBeHidden();
  await changeAttendance();
  const site = dialog.getByRole("combobox", { name: "Site", exact: true });
  await site.press("Enter");
  await page.getByRole("listbox", { name: "Site", exact: true }).getByRole("option", { name: "Second QA site" }).click();
  await page.getByRole("button", { name: "Save and switch", exact: true }).click();
  await expect(site).toHaveValue("tracking-access-second-site");
  await expect(dialog.getByText("Previous site saved.", { exact: true })).toBeVisible();
  await expect(toast).toBeHidden();
  for (const control of [dialog.getByRole("button", { name: "Cancel", exact: true }), save]) {
    await expect(control).toBeInViewport();
    expect(await control.evaluate(button => {
      const rect = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
  }
  await changeAttendance();
  await site.selectOption("tracking-access-completed-site");
  const confirmation = page.getByRole("alertdialog", { name: "Unsaved changes" });
  await confirmation.getByRole("button", { name: "Stay here", exact: true }).click();
  await site.selectOption("tracking-access-completed-site");
  await confirmation.getByRole("button", { name: "Discard and switch", exact: true }).click();
  await expect(dialog.getByText("This site is read-only.", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: /Workforce.*metrics/ }).click();
  await expect(trackingPermissionControl(dialog, "Daily Attendance")).toBeDisabled();
  await expect(trackingPermissionControl(dialog, "Employees")).toBeDisabled();
  await expect(save).toBeDisabled();
});
