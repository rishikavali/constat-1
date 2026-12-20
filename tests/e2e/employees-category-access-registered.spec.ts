import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";
import { createConfirmedLocalUser, createLocalOwnerFixture } from "./local-owner-fixture";

test("registered employee categories keep separate view and edit grants", async ({ page, browser }) => {
  const { admin, email, password, organizationId, siteId } = await createLocalOwnerFixture(page, "Workforce access QA");
  const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };
  const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const owner = createClient<Database>(apiUrl, publishableKey, clientOptions);
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();

  const base = { organization_id: organizationId, project_id: siteId, designation: "Site team", status: "active" as const };
  const { error: seedError } = await owner.from("technical_employees").insert([
    { ...base, name: "Technical access fixture", employee_type: "technical" },
    { ...base, name: "Non-technical access fixture", employee_type: "non_technical" },
  ]);
  expect(seedError).toBeNull();
  const suffix = crypto.randomUUID();
  const employeeEmail = `workforce-${suffix}@example.test`;
  expect((await admin.from("employee_invitations").insert({
    organization_id: organizationId, invitee_email: employeeEmail,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  })).error).toBeNull();
  const employee = await createConfirmedLocalUser(admin, {
    email: employeeEmail, password,
    user_metadata: { full_name: "Workforce QA employee", username: `workforce_${suffix.replaceAll("-", "")}`.slice(0, 40) },
  });
  expect(employee.error).toBeNull();
  const employeeId = employee.data.user!.id;
  expect((await admin.from("organization_memberships").insert({
    organization_id: organizationId, profile_id: employeeId, role: "employee", status: "approved",
    approved_at: new Date().toISOString(),
  })).error).toBeNull();
  const { data: membership, error: membershipError } = await owner.from("project_memberships").insert({
    organization_id: organizationId, project_id: siteId, profile_id: employeeId, status: "active",
    tracking_view_metric_ids: ["non-technical-employees"], tracking_metric_ids: [],
  }).select("id").single();
  expect(membershipError).toBeNull();

  const employeeClient = createClient<Database>(apiUrl, publishableKey, clientOptions);
  expect((await employeeClient.auth.signInWithPassword({ email: employeeEmail, password })).error).toBeNull();
  const initialRows = await employeeClient.from("technical_employees").select("name").eq("project_id", siteId);
  expect(initialRows.error).toBeNull();
  expect(initialRows.data).toEqual([{ name: "Non-technical access fixture" }]);

  const employeePage = await browser.newPage();
  try {
    await employeePage.goto(new URL("/login", page.url()).href);
    await employeePage.getByRole("textbox", { name: /Email Address/ }).fill(employeeEmail);
    await employeePage.locator('input[name="password"]').fill(password);
    await employeePage.getByRole("button", { name: "Login", exact: true }).click();
    await expect(employeePage).toHaveURL(/\/on-site$/);
    await employeePage.goto(new URL("/employees", page.url()).href);
    await expect(employeePage.getByRole("heading", { name: "Employees", level: 1 })).toBeVisible();
    const technical = employeePage.getByRole("region", { name: "Technical employees", exact: true });
    const nonTechnical = employeePage.getByRole("region", { name: "Non-technical employees", exact: true });
    await expect(nonTechnical.locator("tbody")).toContainText("Non-technical access fixture");
    await expect(technical).toHaveCount(0);
    await expect(employeePage.getByRole("button", { name: /^Add .*employee$/ })).toHaveCount(0);
    await nonTechnical.getByRole("button", { name: "View Non-technical access fixture" }).press("Enter");
    const detail = employeePage.getByRole("dialog", { name: "Non-technical access fixture" });
    await expect(detail).toBeVisible();
    await expect(detail.getByRole("button", { name: /Edit record|Delete record/ })).toHaveCount(0);
    await employeePage.goto(new URL("/tracking-groups/Attendance", page.url()).href);
    await expect(employeePage).toHaveURL(/\/on-site\?access=summary$/);
    await expect(employeePage.getByRole("region", { name: "Current active employees" })).toHaveCount(0);
    const organizationMembership = await employeeClient.from("organization_memberships").select("id")
      .eq("profile_id", employeeId).eq("organization_id", organizationId).single();
    expect(organizationMembership.error).toBeNull();
    expect((await owner.rpc("set_employee_summary_access", { target_membership_id: organizationMembership.data!.id, enabled: true })).error).toBeNull();
    await employeePage.goto(new URL("/tracking-groups/Attendance", page.url()).href);
    const active = employeePage.getByRole("region", { name: "Current active employees" });
    await expect(active.locator("dd")).toHaveText(["—", "1", "1"]);
    await expect(active.getByRole("link", { name: "View active technical employees" })).toHaveCount(0);

    await employeePage.goto(new URL("/data", page.url()).href);
    const reportChoice = employeePage.getByRole("combobox", { name: "Report", exact: true });
    await expect(reportChoice.locator("option")).toHaveText(["Employees"]);
    await expect(employeePage.getByRole("button", { name: "Export All Data" })).toHaveCount(0);
    await expect(employeePage.getByRole("combobox", { name: "Category" }).locator("option")).toHaveText(["All", "Non-technical"]);
    const preview = employeePage.getByRole("region", { name: "Report preview" });
    await expect(preview.getByRole("heading", { level: 2 })).toHaveText("Employees");
    await expect(preview.locator("dd")).toHaveText(["Workforce access QA sample site — Disposable local", "Current roster", "1"]);
    const download = employeePage.waitForEvent("download");
    await employeePage.getByRole("button", { name: "Export report" }).click();
    const csv = await readFile((await (await download).path())!, "utf8");
    expect(csv).toContain('"Non-technical access fixture"');
    expect(csv).not.toContain('"Technical access fixture"');

    expect((await owner.from("project_memberships").update({
      tracking_view_metric_ids: ["employees", "non-technical-employees"], tracking_metric_ids: ["employees"],
    }).eq("id", membership!.id)).error).toBeNull();
    await employeePage.goto(new URL("/employees", page.url()).href);
    await expect(technical.getByRole("button", { name: "Add technical employee" })).toBeVisible();
    await expect(nonTechnical.getByRole("button", { name: "Add non-technical employee" })).toHaveCount(0);
    await technical.getByRole("button", { name: "Add technical employee" }).click();
    const add = employeePage.getByRole("dialog", { name: "Add technical employee" });
    await add.getByRole("textbox", { name: "Name *", exact: true }).fill("Authorized technical employee");
    await add.getByRole("textbox", { name: "Designation *", exact: true }).fill("Field coordinator");
    await add.getByRole("button", { name: "Save record" }).click();
    await expect(add).toBeHidden();
    await employeePage.reload();
    await expect(technical.locator("tbody")).toContainText("Authorized technical employee");
    const blocked = await employeeClient.from("technical_employees").insert({
      ...base, name: "Blocked non-technical employee", employee_type: "non_technical",
    });
    expect(blocked.error?.code).toBe("42501");
  } finally {
    await employeePage.close();
  }
});
