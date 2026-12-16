import { test, expect, Page } from "@playwright/test";
import { login, setReportingPreset } from "./helpers";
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
async function confirm(page: Page) {
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
}
async function form(page: Page, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values))
    await page
      .getByRole("dialog")
      .getByLabel(label, { exact: false })
      .fill(value);
}
test("diesel create, image compression, edit, filter, refresh, delete and dashboard recalculation", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await navigate(page, "/diesel");
  const before = Number(
    (await page.locator(".stat").first().locator("strong").innerText()).replace(
      /[^\d.]/g,
      "",
    ),
  );
  await page
    .getByRole("button", { name: "Add Diesel Entry", exact: true })
    .click();
  await form(page, {
    "Diesel filled": "80",
    "Cost per litre": "95",
    "Meter reading": "1245",
  });
  await page
    .getByRole("dialog")
    .getByLabel("Machine", { exact: false })
    .selectOption("machine-1");
  await page
    .getByLabel("Meter photo", { exact: true })
    .setInputFiles({ name: "meter.png", mimeType: "image/png", buffer: png });
  await expect(page.getByAltText("Meter photo preview")).toBeVisible();
  await page
    .getByLabel("Diesel bill photo", { exact: true })
    .setInputFiles({ name: "bill.png", mimeType: "image/png", buffer: png });
  await expect(page.getByAltText("Diesel bill photo preview")).toBeVisible();
  await expect(page.locator(".calculation strong")).toHaveText("₹7,600");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".stat").first().locator("strong")).toHaveText(
    `${new Intl.NumberFormat("en-IN").format(before + 80)} L`,
  );
  await page.reload();
  await expect(page.locator(".stat").first().locator("strong")).toHaveText(
    `${new Intl.NumberFormat("en-IN").format(before + 80)} L`,
  );
  const row = page
    .locator("tbody tr")
    .filter({ has: page.getByText("₹7,600", { exact: true }) })
    .first();
  await row.getByRole("button", { name: /Actions for diesel entry/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await form(page, { "Diesel filled": "81" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByLabel("Filter machine", { exact: true })
    .selectOption("machine-2");
  await expect(
    page.locator("tbody tr").filter({ hasText: "₹7,695" }),
  ).toHaveCount(0);
  await page.getByLabel("Filter machine", { exact: true }).selectOption("");
  await page.locator("tbody tr").filter({ hasText: "₹7,695" })
    .getByRole("button", { name: /Actions for diesel entry/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await confirm(page);
  await expect(page.locator(".stat").first().locator("strong")).toHaveText(
    `${new Intl.NumberFormat("en-IN").format(before)} L`,
  );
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
    .getByRole("button", { name: /Actions for/ })
    .click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await form(page, { Quantity: "5" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .locator("tbody tr")
    .filter({ has: page.getByRole("cell", { name: "Consumed", exact: true }) })
    .filter({ has: page.getByRole("cell", { name: "5", exact: true }) })
    .getByRole("button", { name: /Actions for/ })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await confirm(page);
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
  const todayAttendance = page.getByRole("row", { name: /\d+ \w+ \d{4} 4 2 View record Edit record/ });
  await expect(todayAttendance).toBeVisible();
  await page.reload();
  await expect(todayAttendance).toBeVisible();
  await navigate(page, "/labour");
  await page
    .getByRole("button", { name: "Record labour count", exact: true })
    .click();
  await form(page, { "Zone 1 description": "General crew", "Zone 1 labourers": "63" });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "already exists" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await navigate(page, "/dashboard");
  const workforce = page.getByRole("region", { name: "Workforce" });
  await expect(workforce.getByText("Employees present", { exact: true }).first().locator("..").locator("strong")).toHaveText("4");
  await expect(workforce.getByText("Employees absent", { exact: true }).first().locator("..").locator("strong")).toHaveText("2");
  await expect(workforce.getByText("Labourers", { exact: true }).first().locator("..").locator("strong")).toHaveText("63");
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
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page.locator(".stat").first().locator("strong")).toHaveText(
    "—",
  );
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
    .getByRole("button", { name: "Add Diesel Entry", exact: true })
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
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "View Test Excavator" }).click();
  await page.getByRole("dialog", { name: "Record details" }).getByRole("button", { name: "Edit machine" }).click();
  await form(page, { "Machine name": "Edited Excavator" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("tbody")).toContainText("Edited Excavator");
  await page.getByRole("button", { name: "View Edited Excavator" }).click();
  await page.getByRole("dialog", { name: "Record details" }).getByRole("button", { name: "Delete machine" }).click();
  await confirm(page);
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
  await employee.locator(".record-view-actions").getByRole("button", { name: "Close" }).click();
  await navigate(page, "/attendance");
  await page.getByRole("button", { name: "Mark attendance", exact: true }).first().click();
  await page.getByRole("button", { name: "Mark all present" }).click();
  await page.getByRole("button", { name: "Save attendance" }).click();
  await navigate(page, "/employees");
  await page.getByRole("button", { name: "View Test Engineer" }).click();
  await employee.getByRole("button", { name: "Delete record" }).click();
  await confirm(page);
  await expect(page.getByRole("alertdialog")).toContainText("This employee has attendance history. Mark the employee inactive to keep those records.");
  await navigate(page, "/attendance");
  await setReportingPreset(page, "All time");
  await expect(page.locator(".attendance-days-table tbody tr").first()).toBeVisible();
});
