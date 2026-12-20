import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";
import type { Database as SupabaseDatabase } from "../../src/lib/supabase/database.types";
import { login } from "./helpers";
import { createConfirmedLocalUser, createLocalOwnerFixture } from "./local-owner-fixture";

async function demo(page: Page, role: "Super Admin" | "Employee" = "Super Admin") {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: `Explore as ${role}` }).click();
  await expect(page.getByRole("heading", { name: role === "Super Admin" ? "Today on site" : "On site", exact: true })).toBeVisible();
  await expect(page.getByRole("banner").getByText("Demo", { exact: true })).toBeVisible();
}

test("expense reports preserve filters and export beyond the visible page", async ({ page }) => {
  await demo(page);
  await page.evaluate(day => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const expense = db.accounts.find(row => row.id === "account-expense")!;
    for (let index = 0; index < 16; index++) {
      db.accounts.push({ ...expense, id: `export-qa-${index}`, date: day, amount: 10, photo: "",
        description: index === 0 ? "=1+2 QA export" : `QA export ${index}`, entryNumber: `QA-${index}` });
    }
    db.accounts.push({ ...expense, id: "export-excluded-qa", entryNumber: "QA-excluded", amount: 400, description: "Other expense" });
    localStorage.setItem(key, JSON.stringify(db));
  }, today());
  await page.goto("/accounts?period=Today");
  await page.getByRole("textbox", { name: "Search expenses…" }).fill("QA export");
  await expect(page.locator(".daily-expenses-table tbody tr")).toHaveCount(15);
  await expect(page.locator(".daily-expenses-table tfoot")).toContainText("₹160");
  await expect(page.getByRole("button", { name: "Export", exact: true })).toHaveCount(0);
  await page.goto("/data");
  await page.getByRole("combobox", { name: "Report", exact: true }).selectOption({ label: "Daily Expenses" });
  const dateControl = page.getByRole("button", { name: /Report date range/ });
  await dateControl.click();
  await page.getByRole("menuitem", { name: "Custom" }).click();
  const range = page.getByRole("dialog", { name: "Custom date range" });
  for (const field of ["From", "To"]) await range.getByLabel(field, { exact: true }).fill(today());
  await range.getByRole("button", { name: "Apply" }).click();
  await expect(range).toBeHidden();
  await expect(dateControl).toBeFocused();
  const reportSearch = page.getByRole("textbox", { name: "Search report records" });
  await reportSearch.fill("QA export");
  const preview = page.getByRole("region", { name: "Report preview" });
  await expect(preview.getByRole("heading", { level: 2 })).toHaveText("Daily Expenses");
  await expect(preview.locator("dd")).toContainText(["Residential Tower", displayDate(today()), "16", "QA export", "₹160"]);
  const exportButton = page.getByRole("button", { name: "Export report", exact: true });
  const csvDownload = page.waitForEvent("download");
  await exportButton.click();
  const csv = await readFile((await (await csvDownload).path())!, "utf8");
  expect(csv).toContain('"Daily Expenses"');
  expect(csv).toContain('"Site","Residential Tower');
  expect(csv).toContain(displayDate(today()));
  expect(csv.split("\r\n").filter(line => /^"\d+",/.test(line))).toHaveLength(16);
  expect(csv).toContain(`"'=1+2 QA export"`);
  expect(csv).toContain("₹160");
  expect(csv).not.toContain("Other expense");
  const format = page.getByRole("combobox", { name: "Format", exact: true });
  await format.selectOption("xlsx");
  const excelDownload = page.waitForEvent("download");
  await exportButton.click();
  const excel = await excelDownload;
  expect(excel.suggestedFilename()).toBe("daily-expenses.xlsx");
  const file = (await excel.path())!;
  const xml = execFileSync("unzip", ["-p", file, "xl/worksheets/sheet1.xml"], { encoding: "utf8" });
  const strings = execFileSync("unzip", ["-p", file, "xl/sharedStrings.xml"], { encoding: "utf8" });
  expect(strings).toContain("QA export 15");
  expect(strings).toContain("₹160");
  expect(strings).not.toContain("Other expense");
  expect(xml.match(/<c r="A\d+"><v>\d+<\/v><\/c>/g)).toHaveLength(16);
  expect(xml).not.toContain("<f>");
  await format.selectOption("pdf");
  const openedReport = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Print / Save as PDF" }).click();
  const printable = await openedReport;
  await expect(printable.getByRole("heading", { name: "Daily Expenses" })).toBeVisible();
  await expect(printable.locator("tbody tr:not(.report-total)")).toHaveCount(16);
  await expect(printable.locator(".report-ending > tr")).toHaveCount(2);
  await expect(printable.locator(".report-total")).toContainText("₹160");
  await printable.emulateMedia({ media: "print" });
  await expect(printable.locator(".report-ending")).toHaveCSS("break-inside", "avoid");
  await printable.close();
  await reportSearch.fill("missing expense entry");
  await expect(preview).toContainText("No matching records.");
  await expect(page.getByRole("button", { name: "Print / Save as PDF" })).toBeDisabled();
});

test("record attachments have a keyboard-close viewer with zoom, fit and download", async ({ page }) => {
  await demo(page);
  await page.goto("/accounts?period=All+time");
  await page.getByRole("button", { name: "View expense SITE-0002" }).click();
  const record = page.getByRole("dialog", { name: /^Expense ·/ });
  await expect(record).not.toContainText("Enter the details below");
  const thumbnail = record.getByRole("button", { name: "Open expense bill" });
  await thumbnail.click();
  const viewer = page.getByRole("dialog", { name: "Expense bill" });
  await expect(viewer.getByAltText("Expense bill")).toBeVisible();
  await expect(viewer).not.toContainText("Required fields");
  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await expect(viewer.locator(".record-attachment-image")).toHaveClass(/is-zoomed/);
  await viewer.getByRole("button", { name: "Fit to screen" }).click();
  const downloaded = page.waitForEvent("download");
  await viewer.getByRole("button", { name: "Download", exact: true }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/Expense bill\.(jpeg|png|webp)/);
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(thumbnail).toBeFocused();
});

test("daily report PDF uses the chosen site day and permitted sections", async ({ page, browser, browserName }, info) => {
  await demo(page, "Employee");
  await expect(page.getByRole("button", { name: "Daily report PDF" })).toHaveCount(0);
  await page.goto("/data");
  await expect(page.getByRole("button", { name: "Export All Data" })).toHaveCount(0);
  await expect(page.locator('select option[value="daily"]')).toHaveCount(0);

  const ownerContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const ownerPage = await ownerContext.newPage();
  const { admin, organizationId, siteId, email, password } = await createLocalOwnerFixture(ownerPage, "Daily PDF QA");
  const owner = createClient<SupabaseDatabase>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();
  const chosenDay = shiftDay(today(), -1);
  const works = "Checked the pump\nInspected the hose";
  const remarks = "First remark\nSecond remark";
  await ownerPage.goto("/daily-work-notes?period=All+time");
  await ownerPage.locator(".register-toolbar").getByRole("button", { name: "Add daily note" }).click();
  const form = ownerPage.getByRole("dialog", { name: "Add Work Diary" });
  await form.getByRole("textbox", { name: "Date", exact: true }).fill(chosenDay);
  await form.getByRole("textbox", { name: "Work 1 *" }).fill(works);
  await form.getByRole("textbox", { name: "General remarks" }).fill(remarks);
  await form.getByRole("button", { name: "Save record" }).click();
  await expect(form).toBeHidden();
  // Keep the no-note day printable.
  expect((await owner.from("labour_attendance").insert({
    organization_id: organizationId, project_id: siteId, record_date: today(), labour_count: 7,
  })).error).toBeNull();
  const itemId = crypto.randomUUID();
  expect((await owner.rpc("create_work_item_with_rate", {
    target_project_id: siteId, metric_id: itemId, metric_name: "PDF QA excavation", metric_description: "",
    metric_parameters: [
      { id: "work_sheet_quantity", name: "Quantity executed", dataType: "number", unit: "m³", required: true, showOnDashboard: false },
      { id: "work_sheet_remarks", name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
      { id: "work_sheet_removed", name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
    ],
    sidebar_group: "Daily Work", metric_status: "active", save_mode: "create",
    expected_updated_at: null, expected_workspace_updated_at: null, metric_role: "activity", rate_unit: "m³", rate_amount: 125,
  })).error).toBeNull();
  expect((await owner.from("custom_tracking_entries").insert({
    organization_id: organizationId, project_id: siteId, definition_id: itemId, record_date: chosenDay,
    parameter_values: { work_sheet_quantity: "9" },
  })).error).toBeNull();

  const staffId = crypto.randomUUID();
  const staffEmail = `daily-pdf-${staffId}@example.test`;
  expect((await admin.from("employee_invitations").insert({
    organization_id: organizationId, invitee_email: staffEmail, expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  })).error).toBeNull();
  const staff = await createConfirmedLocalUser(admin, {
    email: staffEmail, password,
    user_metadata: { full_name: "Daily PDF QA employee", username: `pdf_${staffId.replaceAll("-", "")}` },
  });
  expect(staff.error).toBeNull();
  const profileId = staff.data.user!.id;
  expect((await admin.from("organization_memberships").insert({
    organization_id: organizationId, profile_id: profileId, role: "employee", status: "approved",
    approved_at: new Date().toISOString(), can_view_summaries: true,
  })).error).toBeNull();
  const otherGrants = ["attendance", "labour", `custom:${itemId}`, "daily-machinery-usage"];
  expect((await owner.from("project_memberships").insert({
    organization_id: organizationId, project_id: siteId, profile_id: profileId, status: "active", view_work_values: false,
    tracking_view_metric_ids: [...otherGrants, "daily-work-notes"],
    tracking_metric_ids: [],
  })).error).toBeNull();
  await ownerContext.close();

  await login(page, staffEmail, password);
  await page.goto("/data");
  await page.getByRole("combobox", { name: "Report", exact: true }).selectOption("daily");
  await expect(page.getByRole("button", { name: "Export All Data" })).toHaveCount(0);
  const date = page.getByRole("textbox", { name: "Report date", exact: true });
  const preview = page.getByRole("region", { name: "Report preview" });
  const openPrint = async (day: string, name: string) => {
    await expect(preview).toContainText(displayDate(day));
    const report = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Print / Save as PDF" }).click();
    const printable = await report;
    await expect(printable.getByRole("heading", { name: "Daily site report" })).toBeVisible();
    await expect(printable.locator("body")).toContainText(displayDate(day));
    if (browserName === "chromium") await printable.pdf({ path: info.outputPath(`${name}.pdf`), format: "A4", printBackground: true });
    return printable;
  };
  await date.fill(displayDate(chosenDay));
  const diary = preview.getByRole("heading", { name: "Work Diary" });
  await expect(diary).toBeVisible();
  for (const text of [works, remarks]) {
    const value = preview.getByText(text, { exact: true });
    await expect(value).toHaveCSS("white-space", "pre-wrap");
    expect(await value.innerText()).toBe(text);
  }
  const printable = await openPrint(chosenDay, "saved-note");
  for (const title of ["Employee attendance", "Labour", "Work executed", "Machinery usage", "Work Diary"])
    await expect(printable.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect(printable.getByRole("row", { name: "PDF QA excavation 9 m³" })).toBeVisible();
  for (const text of [works, remarks]) expect(await printable.getByText(text, { exact: true }).innerText()).toBe(text);
  await expect(printable.locator("body")).not.toContainText(/₹|Rate|Total value/);
  await printable.close();

  const checkOmitted = async (day: string, name: string) => {
    const output = await openPrint(day, name);
    for (const content of [preview, output.locator("body")])
      await expect(content).not.toContainText(/Work Diary|Checked the pump|First remark/);
    await output.close();
  };
  await date.fill(displayDate(today()));
  await checkOmitted(today(), "no-note");
  expect((await owner.from("project_memberships").update({ tracking_view_metric_ids: otherGrants })
    .eq("project_id", siteId).eq("profile_id", profileId)).error).toBeNull();
  await page.goto(`/data?reportSite=${siteId}&reportDate=${chosenDay}#reports`);
  await checkOmitted(chosenDay, "no-diary-access");
});

test("missing daily sections open the correct dated entry forms", async ({ page }) => {
  await demo(page);
  const date = shiftDay(today(), -9);
  const selection = `reportSite=project-demo&reportDate=${date}`;
  for (const [action, title, label] of [
    ["Mark attendance", "Mark attendance", "Attendance date"],
    ["Record work", "Record daily work quantities", "Date"],
    ["Record usage", "Record usage", "Date"],
    ["Add diary note", "Add Work Diary", "Date"],
  ]) {
    const work = action === "Record work";
    await page.goto(work ? `/on-site?${selection}` : `/dashboard?tab=daily-report&${selection}`);
    const section = work ? `Work executed on ${displayDate(date)}` : "On site";
    const originalUrl = page.url();
    await page.getByRole("region", { name: section, exact: true }).getByRole(work ? "link" : "button", { name: action, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await expect(dialog.getByRole("textbox", { name: new RegExp(`^${label}`) })).toHaveValue(displayDate(date));
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(dialog).toBeHidden();
    if (!work) await expect(page).toHaveURL(originalUrl);
  }
});

test("daily work, stores and machinery batches keep blank or existing rows untouched", async ({ page }) => {
  await demo(page);
  const date = shiftDay(today(), -8);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const earthWork = db.customTrackingDefinitions.find(row => row.id === "demo-earth-work")!;
    db.customTrackingDefinitions.push({ ...earthWork, id: "qa-work-batch", name: "QA Drainage",
      parameters: earthWork.parameters?.map(field => field.dataType === "number" ? { ...field, unit: "running ft" } : field) });
    db.trackingWorkspaces.find(workspace => workspace.projectId === earthWork.projectId)!.customItems.push({
      definitionId: "qa-work-batch", group: "Daily Work",
    });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/stores?tab=usage&period=All+time");
  await page.getByRole("button", { name: "Daily batch" }).click();
  const stores = page.getByRole("dialog", { name: "Record daily store usage" });
  await stores.getByRole("textbox", { name: /^Date/ }).fill(date);
  const itemPickers = stores.getByRole("combobox", { name: /^Usage for/ });
  expect(await itemPickers.count()).toBeGreaterThanOrEqual(2);
  await itemPickers.nth(0).selectOption("Yes");
  await itemPickers.nth(1).selectOption("No");
  await stores.getByRole("button", { name: "Save 2 records" }).click();
  await expect(stores).toBeHidden();
  await page.reload();
  await expect(page.locator(".stores-usage-table tbody tr").filter({ hasText: displayDate(date) })).toHaveCount(2);
  await page.getByRole("button", { name: "Daily batch" }).click();
  await stores.getByRole("textbox", { name: /^Date/ }).fill(date);
  await expect(stores.getByText(/^Already recorded/)).toHaveCount(2);
  await stores.getByRole("button", { name: "Cancel" }).click();

  await page.goto("/work-log?period=All+time");
  await page.getByRole("button", { name: "Daily batch" }).click();
  const work = page.getByRole("dialog", { name: "Record daily work quantities" });
  await work.getByRole("textbox", { name: /^Date/ }).fill(date);
  const qty = work.getByRole("spinbutton", { name: /Quantity for Earth Work/ });
  await qty.fill("-2");
  await work.getByRole("spinbutton", { name: /Quantity for QA Drainage \(running ft\)/ }).fill("12.5");
  await work.getByRole("button", { name: "Save 2 records" }).click();
  await expect(work.getByText("Quantity executed must be 0 or greater")).toBeVisible();
  await qty.fill("7.5");
  await work.getByRole("button", { name: "Save 2 records" }).click();
  await expect(work).toBeHidden();
  await page.reload();
  const workRows = page.locator(".work-sheet-register tbody tr").filter({ hasText: displayDate(date) });
  await expect(workRows).toHaveCount(2);
  await expect(workRows.filter({ hasText: "Earth Work" })).toContainText("7.5");
  await expect(workRows.filter({ hasText: "QA Drainage" })).toContainText(/12.5.*running ft/);

  await page.goto("/daily-machinery-usage?period=All+time");
  await page.getByRole("button", { name: "Record multiple machines" }).click();
  const usage = page.getByRole("dialog", { name: "Record daily machinery usage" });
  await usage.getByRole("textbox", { name: /^Date/ }).fill(date);
  const excavator = usage.locator(".daily-batch-row").filter({ hasText: "Excavator 01" });
  const mixer = usage.locator(".daily-batch-row").filter({ hasText: "Concrete Mixer 01" });
  await excavator.getByRole("spinbutton", { name: /Opening meter/ }).fill("20.5");
  await excavator.getByRole("spinbutton", { name: /Closing meter/ }).fill("19");
  await mixer.getByRole("spinbutton", { name: /Opening meter/ }).fill("5");
  await mixer.getByRole("spinbutton", { name: /Closing meter/ }).fill("5");
  await usage.getByRole("button", { name: "Save 2 records" }).click();
  await expect(usage.getByText(/Closing meter must be greater/)).toBeVisible();
  await excavator.getByRole("spinbutton", { name: /Closing meter/ }).fill("22");
  await expect(excavator.getByText("Calculated usage · 1.5 h")).toBeVisible();
  await usage.getByRole("button", { name: "Save 2 records" }).click();
  await expect(usage).toBeHidden();
  await page.reload();
  const saved = page.locator(".machinery-usage-records-table tbody tr").filter({ hasText: displayDate(date) });
  await expect(saved).toHaveCount(2);
  await expect(saved.filter({ hasText: "Concrete Mixer 01" })).toContainText("0 h");
  await expect(saved.filter({ hasText: "Excavator 01" })).toContainText("1.5 h");
});

for (const width of [1440, 390, 320]) {
  test(`Pricing shows the per-site plan, billing FAQs and checkout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/pricing");
    const main = page.getByRole("main");
    const title = main.getByRole("heading", { name: "Simple pricing for every site." });
    const plan = main.getByRole("region", { name: /early access/i });
    const price = plan.getByText("₹2,999", { exact: true });
    const value = main.getByRole("region", { name: "Still wondering if it’s worth it?" });
    const billing = main.getByRole("region", { name: "How monthly billing works" });
    const faq = main.getByRole("region", { name: "A few things to know" });

    expect(await main.locator("section").evaluateAll(sections => sections.map(section => section.getAttribute("aria-labelledby")))).toEqual([
      "pricing-title", "pricing-plan-title", "pricing-value-title", "monthly-billing-title", "pricing-faq-title",
    ]);
    await expect(page.locator("main + footer")).toBeVisible();
    await expect(title).toHaveCSS("font-weight", "550");
    await expect(price).toHaveCSS("color", "rgb(17, 18, 20)");
    if (width === 1440) {
      await expect(title).toHaveCSS("font-size", "46px");
      await expect(price).toHaveCSS("font-size", "58px");
    }
    await expect(plan).toContainText("₹2,999 per site/month");
    await expect(plan).toContainText("Each site is billed separately.");
    await expect(plan).toContainText("Next: enter your site details.");
    await expect(plan.getByRole("listitem")).toHaveText([
      "Machinery, workforce and materials",
      "Work Log, Accounts and Site Operations",
      "Dashboard statistics and summaries",
      "Custom tracking fields",
      "Team access and permissions",
    ]);

    const notice = main.getByText("Staging checkout · Test payments only", { exact: true });
    if (await notice.count()) await expect(plan.getByText("Staging checkout · Test payments only")).toBeVisible();
    const planBounds = (await plan.boundingBox())!;
    const valueBounds = (await value.boundingBox())!;
    expect(valueBounds.x).toBe(planBounds.x);
    expect(valueBounds.width).toBe(planBounds.width);
    const gap = valueBounds.y - planBounds.y - planBounds.height;
    expect(gap).toBeGreaterThanOrEqual(16);
    expect(gap).toBeLessThanOrEqual(20);
    await expect(value).toHaveCSS("background-image", /^linear-gradient/);
    await expect(value).toHaveCSS("animation-name", "none");
    await expect(value).toHaveCSS("flex-direction", width === 1440 ? "row" : "column");
    await expect(value).toContainText("Spot gaps in materials, machinery and spending while you can still act on them.");
    await expect(value.locator("p")).toHaveCSS("color", "rgb(32, 26, 18)");
    await expect(billing.getByRole("heading", { level: 3 })).toHaveText([
      "One subscription per site", "Set up your first site", "Complete and renew",
    ]);
    await expect(billing).toContainText("complete payment. Then create and confirm your account with the same email.");
    await expect(billing.getByRole("link", { name: "Completion and renewal details" }))
      .toHaveAttribute("href", "/policies/cancellation-refunds");

    const questions = faq.locator("details");
    const exampleAnswers = [
      ["Is there a free trial?", "There is no free trial."],
      ["Can I add more sites?", "its own monthly subscription"],
      ["What happens when I complete a site?", "The site becomes read-only immediately and billing pauses."],
      ["How do cancellation and renewal work?", "After expiry, a verified payment reopens the site"],
    ];
    await expect(questions).toHaveCount(exampleAnswers.length);
    await expect(faq.locator("details[open]")).toHaveCount(0);
    for (const [index, [question, answer]] of exampleAnswers.entries()) {
      const item = questions.nth(index);
      const summary = item.locator("summary");
      await expect(summary).toHaveText(question);
      await expect(item.getByText(answer)).toBeHidden();
      await summary.press(index === 0 ? "Enter" : "Space");
      await expect(summary).toHaveCSS("outline-style", "solid");
      await expect(item.getByText(answer)).toBeVisible();
      await expect(faq.locator("details[open]")).toHaveCount(1);
    }
    await questions.last().locator("summary").click();
    await expect(faq.locator("details[open]")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    const setup = "Set up your first site";
    const mainAction = plan.getByRole("link", { name: setup });
    const goldAction = value.getByRole("link", { name: setup });
    const actionBackground = await mainAction.evaluate(element => getComputedStyle(element).backgroundColor);
    await expect(goldAction).toHaveCSS("background-color", actionBackground);
    await expect(goldAction).toHaveCSS("color", "rgb(255, 255, 255)");
    if (width < 740) {
      const action = (await mainAction.boundingBox())!;
      const features = (await plan.getByRole("heading", { name: "Included with every site" }).boundingBox())!;
      expect(action.y + action.height).toBeLessThan(features.y);
    }
    for (const action of [mainAction, goldAction]) {
      await expect(action).toHaveAttribute("href", "/subscribe");
      await action.click();
      await expect(page).toHaveURL(/\/subscribe$/);
      await expect(page.getByRole("heading", { name: "Start your first site." })).toBeVisible();
      await expect(page.getByText("₹2,999 per site/month", { exact: false }).first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Continue to payment" })).toBeVisible();
      await page.goto("/pricing");
    }
  });
}
