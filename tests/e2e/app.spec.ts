import { test, expect, Page } from "@playwright/test";
import { login, setReportingPreset } from "./helpers";
import { displayDate, today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";

test.beforeEach(async ({ page }) => {
  await login(page);
});
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=",
  "base64",
);
async function navigate(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0);
}
async function confirm(page: Page, label = "Confirm") {
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: label, exact: true })
    .click();
}
async function form(page: Page, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values))
    await page
      .getByRole("dialog")
      .getByLabel(label, { exact: false })
      .fill(value);
}
test("diesel CRUD preserves historical attachments and recalculates dashboard totals", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await navigate(page, "/dashboard");
  const dieselTotal = page.getByRole("region", { name: "Diesel filled", exact: true });
  const litres = dieselTotal.locator(".summary-measure strong");
  const cardLitres = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  await expect(litres).toHaveText(/^[\d,]+\.\d{2}$/);
  const before = Number((await litres.innerText()).replaceAll(",", ""));
  await navigate(page, "/diesel?period=All+time");
  await page.getByRole("button", { name: "Record diesel", exact: true }).first().click();
  const form = page.getByRole("dialog", { name: "Record diesel", exact: true });
  await form.getByLabel("Machine").selectOption("machine-1");
  await form.getByLabel("Quantity (L)").fill("83");
  await form.getByLabel("Rate (₹/L)").fill("95");
  await form.getByLabel("Meter reading").fill("1500");
  await expect(form.locator('input[type="file"]')).toHaveCount(0);
  await expect(form.locator(".machinery-form-result output")).toHaveText("₹7,885");
  await form.getByRole("button", { name: "Save diesel", exact: true }).click();
  await expect(form).toBeHidden();
  await navigate(page, "/dashboard");
  await expect(litres).toHaveText(cardLitres.format(before + 83));
  await page.reload();
  await expect(litres).toHaveText(cardLitres.format(before + 83));

  await navigate(page, "/diesel?period=All+time");
  const row = (amount: string) => page.getByRole("row").filter({ has: page.getByRole("cell", { name: amount, exact: true }) });
  await expect(row("₹7,885")).toBeVisible();
  // New diesel forms omit uploads. Model a record from the older form with its saved attachments.
  await page.evaluate(photo => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const record = db.diesel.find(entry => entry.projectId === "project-demo" && entry.machineId === "machine-1" && entry.litres === 83)!;
    Object.assign(record, { photo, billPhoto: photo });
    localStorage.setItem(key, JSON.stringify(db));
  }, `data:image/png;base64,${png.toString("base64")}`);
  await page.reload();
  await row("₹7,885").getByRole("button", { name: /View diesel entry/ }).click();
  const details = page.getByRole("dialog", { name: /^Diesel entry ·/ });
  await expect(details.getByAltText("Saved meter photo")).toBeVisible();
  await expect(details.getByRole("button", { name: "Open diesel bill" })).toBeVisible();
  await details.getByRole("button", { name: "Edit record", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit diesel", exact: true });
  await edit.getByLabel("Quantity (L)").fill("81");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await navigate(page, "/diesel?period=All+time&machineId=machine-2");
  await expect(row("₹7,695")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear machine filter" }).click();
  await row("₹7,695").getByRole("button", { name: /View diesel entry/ }).click();
  await expect(details.getByAltText("Saved meter photo")).toBeVisible();
  await expect(details.getByRole("button", { name: "Open diesel bill" })).toBeVisible();
  await details.getByRole("button", { name: "Delete record" }).click();
  await confirm(page, "Delete record");
  await expect(row("₹7,695")).toHaveCount(0);
  await navigate(page, "/dashboard");
  await expect(litres).toHaveText(cardLitres.format(before));
  expect(errors).toEqual([]);
});
test("material create, edit, negative-stock validation, delete and inventory", async ({
  page,
}) => {
  await navigate(page, "/materials");
  await page
    .getByRole("button", { name: "Add Material Transaction", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Material", { exact: false })
    .selectOption("Steel");
  await form(page, { Quantity: "20", Invoice: "TEST-RECEIPT" });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Add Material Transaction", exact: true })
    .click();
  await page.getByRole("dialog").getByLabel("Material", { exact: false }).selectOption("Steel");
  await page
    .getByRole("dialog")
    .getByLabel("Transaction type")
    .selectOption("Consumed");
  await form(page, { Quantity: "1000", Notes: "TEST-CONSUME" });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Only 45 tonnes currently available." }),
  ).toBeVisible();
  await form(page, { Quantity: "7" });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .locator("tbody tr")
    .filter({ has: page.getByRole("cell", { name: "Consumed", exact: true }) })
    .filter({ has: page.getByRole("cell", { name: "7", exact: true }) })
    .getByRole("button", { name: /^View / })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit record" }).click();
  await form(page, { Quantity: "5" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .locator("tbody tr")
    .filter({ has: page.getByRole("cell", { name: "Consumed", exact: true }) })
    .filter({ has: page.getByRole("cell", { name: "5", exact: true }) })
    .getByRole("button", { name: /^View / })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete record" }).click();
  await confirm(page, "Delete record");
  await navigate(page, "/inventory");
  await expect(
    page.locator("tbody tr").filter({ hasText: "Steel" }).locator("td").nth(3),
  ).toHaveText("45");
});
test("bulk attendance, labour uniqueness and workforce", async ({ page }) => {
  await navigate(page, "/attendance");
  await page.getByRole("button", { name: "Mark attendance", exact: true }).first().click();
  await page.getByRole("button", { name: "Mark all present" }).click();
  const groups = page.getByRole("group");
  await groups
    .nth(4)
    .getByRole("button", { name: "Absent", exact: true })
    .click();
  await groups
    .nth(5)
    .getByRole("button", { name: "Absent", exact: true })
    .click();
  await page.getByRole("button", { name: "Save attendance" }).click();
  const todayAttendance = page.getByRole("row").filter({ has: page.getByRole("cell", { name: displayDate(today()), exact: true }) });
  await expect(todayAttendance.getByRole("cell").nth(2)).toHaveText("4");
  await expect(todayAttendance.getByRole("cell").nth(3)).toHaveText("2");
  await page.reload();
  await expect(todayAttendance.getByRole("cell").nth(2)).toHaveText("4");
  await expect(todayAttendance.getByRole("cell").nth(3)).toHaveText("2");
  await navigate(page, "/labour");
  await page
    .getByRole("button", { name: "Record labour count", exact: true })
    .click();
  await form(page, { "Zone 1 description": "General crew", "Zone 1 labourers": "63" });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "already exists" }),
  ).toBeVisible();
  await page.goto("/dashboard");
  const workforce = page.getByRole("region", { name: "Workforce attendance", exact: true });
  await expect(workforce.getByRole("link", { name: "Employees present: 4" })).toBeVisible();
  await expect(workforce.getByRole("link", { name: "Employees absent: 2" })).toBeVisible();
  await expect(workforce.getByRole("link", { name: "Labourers: 63" })).toBeVisible();
});
test("project isolation, backup round-trip, reset persistence, and sample reload", async ({
  page,
}) => {
  await navigate(page, "/my-sites");
  await page.getByRole("button", { name: "Add Site", exact: true }).click();
  await form(page, {
    "Site name": "Second site",
    "Site location": "Pune",
  });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Current project" }).first().selectOption({ label: "Second site — Pune" });
  await navigate(page, "/diesel");
  await expect(page.getByRole("heading", { name: "No entries yet." })).toBeVisible();
  await page.getByRole("combobox", { name: "Current project" }).selectOption("project-demo");
  await expect(page.locator(".diesel-record-table tbody tr").first()).toContainText("Excavator 01");
  await page.getByRole("combobox", { name: "Current project" }).selectOption({ label: "Second site — Pune" });
  await expect(page.getByRole("heading", { name: "No entries yet." })).toBeVisible();
  await navigate(page, "/data");
  const downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export All Data", exact: true })
    .click();
  const download = await downloadPromise;
  const file = await download.path();
  expect(file).toBeTruthy();
  await page
    .getByRole("button", { name: "Reset Application Data", exact: true })
    .click();
  await confirm(page);
  await page.reload();
  await expect(page.getByRole("banner")).toContainText("No company");
  await page.locator("#backup-input").setInputFiles(file!);
  await confirm(page);
  await expect(page.getByRole("combobox", { name: "Current project" }).first()).toContainText("Second site");
  await page
    .getByRole("button", { name: "Load Sample Data", exact: true })
    .click();
  await confirm(page);
  await expect(page.getByRole("combobox", { name: "Current project" }).first()).not.toContainText(
    "Second site",
  );
});
test("all pages and mobile entry fit the viewport", async ({ page }) => {
  for (const path of [
    "/",
    "/diesel",
    "/machinery",
    "/employees",
    "/attendance",
    "/labour",
    "/materials",
    "/inventory",
    "/my-sites",
    "/help",
  ]) {
    await navigate(page, path);
    await expect(page.locator("h1")).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await navigate(page, "/dashboard");
  await page.screenshot({
    path: "test-results/dashboard-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await page.getByRole("button", { name: "Expand Machinery" }).click();
  await page.getByRole("link", { name: "Diesel Log", exact: true }).click();
  await page
    .getByRole("button", { name: "Record diesel", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/diesel-mobile.png",
    fullPage: true,
  });
});

test("machinery and employee registry CRUD on a newly created demo site", async ({
  page,
}) => {
  await navigate(page, "/my-sites");
  await page
    .getByRole("button", { name: "Add Site", exact: true })
    .first()
    .click();
  await form(page, {
    "Site name": "New Tower",
    "Site location": "Chennai",
  });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Current project" }).selectOption({ label: "New Tower — Chennai" });
  await navigate(page, "/machinery");
  await page
    .getByRole("button", { name: "Add machine", exact: true })
    .first()
    .click();
  await form(page, { "Machine name": "Test Excavator", "Machine type": "Excavator" });
  await page.getByRole("button", { name: "Save machine", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "View Test Excavator" }).click();
  await page.getByRole("dialog", { name: "Test Excavator" }).getByRole("button", { name: "Edit record" }).click();
  await form(page, { "Machine name": "Edited Excavator" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("tbody")).toContainText("Edited Excavator");
  await page.getByRole("button", { name: "View Edited Excavator" }).click();
  await page.getByRole("dialog", { name: "Edited Excavator" }).getByRole("button", { name: "Delete record" }).click();
  await confirm(page, "Delete record");
  await expect(page.locator(".empty")).toBeVisible();
  await navigate(page, "/employees");
  await page
    .getByRole("button", { name: "Add technical employee", exact: true })
    .first()
    .click();
  await form(page, {
    Name: "Test Engineer",
    Designation: "Quality Specialist",
  });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "View Test Engineer" }).click();
  const employee = page.getByRole("dialog", { name: "Test Engineer" });
  await employee.getByRole("button", { name: "Edit record" }).click();
  await form(page, { Designation: "Senior Quality Specialist" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(employee).toContainText("Senior Quality Specialist");
  await employee.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(page.locator("tbody")).toContainText("Senior Quality Specialist");
  await navigate(page, "/attendance");
  await page.getByRole("button", { name: "Mark attendance", exact: true }).first().click();
  await page.getByRole("button", { name: "Mark all present" }).click();
  await page.getByRole("button", { name: "Save attendance" }).click();
  await expect(page.getByText(/Attendance saved/)).toBeVisible();
  await navigate(page, "/employees");
  await page.getByRole("button", { name: "View Test Engineer" }).click();
  await employee.getByRole("button", { name: "Delete record" }).click();
  await confirm(page, "Delete record");
  await expect(page.getByRole("alertdialog")).toContainText("This employee has attendance history. Mark the employee inactive to keep those records.");
  await navigate(page, "/attendance");
  await setReportingPreset(page, "All time");
  await expect(page.locator(".attendance-days-table tbody tr").first()).toBeVisible();
});
