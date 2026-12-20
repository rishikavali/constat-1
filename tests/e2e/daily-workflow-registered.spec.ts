import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { readFile } from "node:fs/promises";
import { businessDay } from "../../src/lib/entry-edit-window";
import { displayDate, shiftDay } from "../../src/lib/format";
import type { Database } from "../../src/lib/supabase/database.types";
import { WORK_QUANTITY, WORK_REMARKS, WORK_REMOVED } from "../../src/lib/work-sheet";
import { login } from "./helpers";
import { createConfirmedLocalUser, createLocalOwnerFixture } from "./local-owner-fixture";

const reportPreview = (page: Page) => page.getByRole("region", { name: "Report preview" });
const previewValue = (page: Page, label: string) => reportPreview(page).locator("dl > div")
  .filter({ has: page.getByText(label, { exact: true }) }).locator("dd");

async function recordMeterReadings(dialog: ReturnType<Page["getByRole"]>, opening: string, closing: string) {
  await dialog.getByRole("spinbutton", { name: /^Opening meter/ }).fill(opening);
  await dialog.getByRole("spinbutton", { name: /^Closing meter/ }).fill(closing);
}

async function exportDay(page: Page, reportId: string, site: string, day: string, count: number, totals: Record<string, string>) {
  await page.getByRole("combobox", { name: "Report", exact: true }).selectOption(reportId);
  await page.getByRole("button", { name: /^Report date range:/ }).click();
  await page.getByRole("menuitem", { name: "Custom", exact: true }).click();
  const range = page.getByRole("dialog", { name: "Custom date range" });
  await range.getByLabel("From", { exact: true }).fill(day);
  await range.getByLabel("To", { exact: true }).fill(day);
  await range.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(previewValue(page, "Site")).toHaveText(site);
  await expect(previewValue(page, "Period")).toHaveText(`Custom · ${displayDate(day)}`);
  await expect(previewValue(page, "Matching records")).toHaveText(String(count));
  for (const [label, value] of Object.entries(totals)) await expect(previewValue(page, label)).toHaveText(value);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export report", exact: true }).click();
  const rows = (await readFile((await (await download).path())!, "utf8")).split("\r\n");
  expect(rows).toContain(`"Site","${site}"`);
  expect(rows).toContain(`"Period","Custom · ${displayDate(day)}"`);
  expect(rows).toContain(`"Matching records","${count}"`);
  for (const [label, value] of Object.entries(totals)) expect(rows).toContain(`"${label}","${value}"`);
  return rows;
}

test("an Employee records a complete day and its registers, summaries and permitted exports agree", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const siteLabel = "Daily workflow QA";
  const siteName = `${siteLabel} sample site — Disposable local`;
  const { admin, email, password, organizationId, siteId } = await createLocalOwnerFixture(page, siteLabel);
  const authenticated = () => createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const owner = authenticated();
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();

  const day = businessDay();
  const earlier = shiftDay(day, -3);
  const dayRange = `?period=Custom&from=${day}&to=${day}`;
  const siteScope = { organization_id: organizationId, project_id: siteId };
  const roster = await owner.from("technical_employees").insert(["QA surveyor", "QA operator"].map(name =>
    ({ ...siteScope, name, designation: "Field team", status: "active" as const }))).select("id, name");
  expect(roster.error).toBeNull();

  const fleet = await owner.from("machines").insert([
    { ...siteScope, name: "QA crane", type: "Crane", meter_unit: "Hours" },
    { ...siteScope, name: "QA truck", type: "Truck", meter_unit: "Kilometres" },
  ]).select("id, name");
  expect(fleet.error).toBeNull();
  const craneId = fleet.data!.find(machine => machine.name === "QA crane")!.id;
  const itemId = crypto.randomUUID();
  expect((await owner.rpc("create_work_item_with_rate", {
    target_project_id: siteId, metric_id: itemId, metric_name: "QA excavation", metric_description: "",
    metric_parameters: [
      { id: WORK_QUANTITY, name: "Quantity executed", dataType: "number", unit: "m³", required: true, showOnDashboard: true },
      { id: WORK_REMARKS, name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
      { id: WORK_REMOVED, name: "Archived", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
    ],
    sidebar_group: "Daily Work", metric_status: "active", save_mode: "create", expected_updated_at: null,
    expected_workspace_updated_at: null, metric_role: "activity", rate_unit: "m³", rate_amount: 456,
  })).error).toBeNull();

  // Keep a prior day in the same site's history to exercise period boundaries.
  expect((await owner.from("material_transactions").insert({
    ...siteScope, material: "cement", transaction_type: "received", record_date: earlier, quantity: 40,
  })).error).toBeNull();
  await page.goto("/daily-machinery-usage");
  await page.locator(".register-toolbar").getByRole("button", { name: "Record one machine", exact: true }).click();
  const earlierUsage = page.getByRole("dialog", { name: "Record usage", exact: true });
  await earlierUsage.getByRole("textbox", { name: "Date", exact: true }).fill(earlier);
  await earlierUsage.getByRole("combobox", { name: /^Machine/ }).selectOption(craneId);
  await recordMeterReadings(earlierUsage, "98", "100");
  await earlierUsage.getByRole("button", { name: "Save usage", exact: true }).click();
  await expect(earlierUsage).toBeHidden();

  const workerEmail = `day-${crypto.randomUUID()}@example.test`;
  const invite = await owner.rpc("create_employee_invitation", {
    target_email: workerEmail, target_organization_id: organizationId,
  });
  expect(invite.error).toBeNull();
  const identity = await createConfirmedLocalUser(admin, {
    email: workerEmail, password, user_metadata: { full_name: "Daily workflow Employee" },
  });
  expect(identity.error).toBeNull();
  const workerId = identity.data.user!.id;
  const worker = authenticated();
  expect((await worker.auth.signInWithPassword({ email: workerEmail, password })).error).toBeNull();
  const membership = await worker.rpc("accept_employee_invitation", { invitation_code: invite.data! });
  expect(membership.error).toBeNull();
  expect((await owner.rpc("approve_employee_membership", {
    target_membership_id: membership.data!, target_project_ids: [siteId],
  })).error).toBeNull();
  const grants = ["attendance", "daily-machinery-usage", "cement", `custom:${itemId}`];
  expect((await owner.from("project_memberships").update({
    tracking_view_metric_ids: grants, tracking_metric_ids: grants, view_work_values: false,
  }).eq("profile_id", workerId).eq("project_id", siteId)).error).toBeNull();

  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const staff = await context.newPage();
    await login(staff, workerEmail, password, "/on-site");
    const onSite = staff.getByRole("region", { name: "On site", exact: true });
    const onSiteLink = staff.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "On site", exact: true });
    await expect(onSite.locator('input[aria-label="Choose report date"]')).toHaveValue(day);
    await expect(onSite.getByRole("link", { name: "Record work", exact: true })).toBeVisible();
    const onSiteUrl = staff.url();
    const onSiteNavigation = await staff.evaluate(() => performance.timeOrigin);
    await onSite.getByRole("button", { name: "Mark attendance", exact: true }).click();
    const marks = staff.getByRole("dialog", { name: "Mark attendance", exact: true });
    await marks.getByRole("group", { name: /Attendance for QA surveyor/ }).getByRole("button", { name: "Present" }).click();
    await marks.getByRole("group", { name: /Attendance for QA operator/ }).getByRole("button", { name: "Absent" }).click();
    await marks.getByRole("button", { name: "Save attendance", exact: true }).click();
    await expect(marks).toBeHidden();
    await expect(staff).toHaveURL(onSiteUrl);
    await expect(onSite.getByRole("link", { name: "View attendance", exact: true })).toBeVisible();
    expect(await staff.evaluate(() => performance.timeOrigin)).toBe(onSiteNavigation);

    await onSite.getByRole("button", { name: "Record usage", exact: true }).click();
    const usage = staff.getByRole("dialog", { name: "Record usage", exact: true });
    await usage.getByRole("combobox", { name: /^Machine/ }).selectOption(craneId);
    await expect(usage.locator(".machinery-previous-reading")).toContainText(`100 h · ${displayDate(earlier)}`);
    await recordMeterReadings(usage, "100", "105");
    await usage.getByRole("button", { name: "Save usage", exact: true }).click();
    await expect(usage).toBeHidden();
    await expect(staff).toHaveURL(onSiteUrl);
    expect(await staff.evaluate(() => performance.timeOrigin)).toBe(onSiteNavigation);
    await onSite.getByRole("link", { name: "View usage sheet", exact: false }).click();
    await expect(staff.getByRole("dialog").getByRole("table").getByText("QA crane", { exact: true })).toBeVisible();
    await staff.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).first().click();
    await staff.locator(".register-toolbar").getByRole("button", { name: "Record one machine", exact: true }).click();
    await usage.getByRole("combobox", { name: /^Machine/ }).selectOption({ label: "QA truck" });
    await recordMeterReadings(usage, "200", "220");
    await usage.getByRole("button", { name: "Save usage", exact: true }).click();
    await expect(usage).toBeHidden();
    await expect(staff.locator(".machinery-usage-records-table tbody tr")).toHaveCount(2);

    await staff.goto(`/cement${dayRange}`);
    for (const [type, quantity] of [["Received", "10"], ["Consumed", "3"]]) {
      await staff.locator(".register-toolbar").getByRole("button", { name: "Add Cement Entry", exact: true }).click();
      const material = staff.getByRole("dialog", { name: /Add Cement/i });
      await material.getByRole("combobox", { name: /Transaction type/ }).selectOption(type);
      await material.getByRole("spinbutton", { name: /Quantity/ }).fill(quantity);
      await material.getByRole("button", { name: "Save record", exact: true }).click();
      await expect(material).toBeHidden();
    }
    await expect(staff.getByRole("region", { name: "Records table" }).locator("tbody tr")).toHaveCount(2);
    await onSiteLink.click();

    await onSite.getByRole("link", { name: "Record work", exact: true }).click();
    const work = staff.getByRole("dialog", { name: "Record daily work quantities" });
    await work.getByRole("spinbutton", { name: /Quantity for QA excavation/ }).fill("12.5");
    await work.getByRole("button", { name: "Save 1 record", exact: true }).click();
    await expect(work).toBeHidden();
    const returnToDay = staff.getByRole("link", { name: "← Daily report", exact: true });
    await expect(returnToDay).toHaveAttribute("href", new RegExp(`^/on-site\\?.*reportSite=${siteId}&reportDate=${day}$`));
    await returnToDay.click();
    await expect(staff).toHaveURL(new RegExp(`/on-site\\?.*reportSite=${siteId}&reportDate=${day}$`));
    await staff.reload();
    await expect(onSite.getByText("Employees present", { exact: true }).locator("..").locator("strong")).toHaveText("1");
    await expect(onSite.getByText("Employees absent", { exact: true }).locator("..").locator("strong")).toHaveText("1");
    await expect(onSite).toContainText("5 h");
    await expect(onSite).toContainText("20 km");
    await expect(onSite).toContainText(/12\.5\s*m³/);

    const marksSaved = await owner.from("technical_attendance").select("employee_id, status, created_by")
      .eq("project_id", siteId).eq("record_date", day);
    expect(marksSaved.error).toBeNull();
    expect(marksSaved.data).toEqual(expect.arrayContaining(roster.data!.map(person => ({
      employee_id: person.id, status: person.name === "QA surveyor" ? "present" : "absent", created_by: workerId,
    }))));
    expect(marksSaved.data).toHaveLength(2);
    const saved = await owner.from("default_tracking_entries").select("id, record_date, field_values")
      .eq("project_id", siteId).eq("metric_id", "daily-machinery-usage");
    expect(saved.error).toBeNull();
    expect(saved.data).toHaveLength(3);
    expect(saved.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ record_date: earlier, field_values: expect.objectContaining({ opening: "98", closing: "100", unit: "Hours" }) }),
      expect.objectContaining({ record_date: day, field_values: expect.objectContaining({ opening: "100", closing: "105", unit: "Hours" }) }),
      expect.objectContaining({ record_date: day, field_values: expect.objectContaining({ opening: "200", closing: "220", unit: "Kilometres" }) }),
    ]));
    expect((await owner.from("machines").update({ meter_unit: "Kilometres" }).eq("id", craneId).select("meter_unit").single()).data)
      .toEqual({ meter_unit: "Kilometres" });
    const history = await owner.from("default_tracking_entries").select("id, record_date, field_values")
      .eq("project_id", siteId).eq("metric_id", "daily-machinery-usage");
    expect(history.data).toEqual(expect.arrayContaining(saved.data!));
    expect(history.data).toHaveLength(saved.data!.length);
    await page.goto(`/daily-machinery-usage?period=Custom&from=${earlier}&to=${earlier}`);
    await page.getByRole("button", { name: /^View QA crane usage on/ }).click();
    await expect(page.getByRole("dialog", { name: /^Machinery Usage ·/ })).toContainText("98 → 100 h");

    await page.goto(`/tracking-groups/Machinery${dayRange}`);
    const summary = page.getByRole("region", { name: "Machinery Usage", exact: true });
    await expect(summary.getByText("5 h", { exact: true }).first()).toBeVisible();
    await expect(summary.getByText("20 km", { exact: true }).first()).toBeVisible();
    await expect(summary).not.toContainText("2 h");
    await page.goto(`/tracking-groups/Attendance${dayRange}`);
    await expect(page.getByRole("region", { name: "Attendance totals by employee" }).locator("tfoot td")).toHaveText(["1", "1"]);
    await page.goto(`/tracking-groups/Materials${dayRange}`);
    const cement = page.getByRole("region", { name: "Cement", exact: true });
    await expect(cement).toContainText("10 bags");
    await expect(cement).toContainText("3 bags");
    await page.goto(`/work-activities${dayRange}`);
    await expect(page.getByRole("main")).toContainText(/12\.5\s*m³/);

    await staff.goto("/data");
    const reports = staff.getByRole("combobox", { name: "Report", exact: true });
    await expect(reports.locator('option[value="daily"]')).toHaveCount(0);
    await expect(reports.locator('option[value="machinery"]')).toHaveCount(0);
    const attendanceCsv = await exportDay(staff, "attendance", siteName, day, 1, {
      "Total present": "1 employee-days", "Total absent": "1 employee-days",
    });
    expect(attendanceCsv).toContain(`"1","${displayDate(day)}","1","1"`);
    const usageCsv = await exportDay(staff, "daily-machinery-usage", siteName, day, 2, {
      "Recorded hours": "5 h", "Recorded distance": "20 km", "Machines used": "2",
    });
    expect(usageCsv).toEqual(expect.arrayContaining([
      expect.stringMatching(/"QA crane","[^"]*","100","105","5 h"$/),
      expect.stringMatching(/"QA truck","[^"]*","200","220","20 km"$/),
    ]));
    expect(usageCsv.join("\n")).not.toContain(displayDate(earlier));
    const materialCsv = await exportDay(staff, "cement", siteName, day, 2, { Received: "10 bags", Consumed: "3 bags" });
    expect(materialCsv).toEqual(expect.arrayContaining([
      expect.stringContaining('"Received","10","bags"'), expect.stringContaining('"Consumed","3","bags"'),
    ]));
    expect(materialCsv.join("\n")).not.toContain(displayDate(earlier));
    const workCsv = await exportDay(staff, "work-log", siteName, day, 1, { "Quantity executed": "12.5 m³" });
    expect(workCsv).toContain(`"1","${displayDate(day)}","QA excavation","12.5","m³"`);
    expect(workCsv.join("\n")).not.toMatch(/456|rate|₹/i);
    await onSiteLink.click();
    await expect(onSite).toContainText(/12\.5\s*m³/);
  } finally {
    await context.close();
  }
});
