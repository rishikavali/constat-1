import { test, expect, Page } from "@playwright/test";
import { login } from "./helpers";
test.beforeEach(async ({ page }) => {
  await login(page);
});
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=",
  "base64",
);
async function go(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("main h1").first()).toBeVisible();
}
async function save(page: Page, edit = false) {
  await page
    .getByRole("dialog")
    .getByRole("button", {
      name: edit ? "Save changes" : "Save record",
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
async function fill(page: Page, values: Record<string, string>) {
  for (const [k, v] of Object.entries(values))
    await page.getByRole("dialog").getByLabel(k, { exact: false }).fill(v);
}
async function remove(page: Page, text: string) {
  const row = page
    .locator("tbody tr")
    .filter({ hasText: text });
  const menu = row.getByRole("button", { name: /^Actions for / });
  if (await menu.count()) {
    await menu.click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
  } else {
    await row.getByRole("button", { name: "Delete record" }).click();
  }
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
}
async function project(page: Page) {
  await go(page, "/my-sites");
  await page.getByRole("button", { name: "Add Site", exact: true }).click();
  await fill(page, {
    "Site name": "Operations Test",
    "Site location": "Chennai",
  });
  await save(page);
  const selector = page.getByRole("combobox", { name: "Current project" }).first();
  await selector.selectOption({ label: "Operations Test — Chennai" });
  await expect(selector.locator("option:checked")).toHaveText("Operations Test — Chennai");
}

test("steel entries share site inventory and remain correct through CRUD", async ({
  page,
}) => {
  await project(page);
  await go(page, "/materials");
  await page
    .getByRole("button", { name: "Add Material Transaction", exact: true })
    .first()
    .click();
  await fill(page, { Quantity: "20" });
  await save(page);
  await go(page, "/steel");
  await page.getByRole("button", { name: "Add Steel Entry" }).first().click();
  await page.getByRole("dialog").getByLabel("Transaction type").selectOption("Consumed");
  await fill(page, { Quantity: "7" });
  await save(page);
  await go(page, "/inventory");
  await expect(page.locator("tbody tr").filter({ hasText: "Steel" })).toContainText("13");
  await go(page, "/steel");
  await page.locator("tbody tr").filter({ hasText: "Consumed" }).getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await fill(page, { Quantity: "5" });
  await save(page, true);
  await go(page, "/inventory");
  await expect(page.locator("tbody tr").filter({ hasText: "Steel" })).toContainText("15");
  await go(page, "/steel");
  await remove(page, "Consumed");
  await go(page, "/inventory");
  await expect(page.locator("tbody tr").filter({ hasText: "Steel" })).toContainText("20");
});

test("store admin and employee workflows preserve three owned pumps after two are used", async ({
  page,
}) => {
  await project(page);
  await go(page, "/stores");
  await page.getByRole("tab", { name: "Inventory", exact: true }).click();
  await page
    .getByRole("button", { name: "Add Store Item", exact: true })
    .first()
    .click();
  await fill(page, {
    "Item name": "Test Water Pump",
    Specification: "3 HP",
    "Total owned quantity": "3",
  });
  await save(page);
  const siteId = await page
    .getByLabel("Current project", { exact: true })
    .first()
    .inputValue();
  await page.goto("/users");
  await page.getByRole("tab", { name: "Site Access", exact: true }).click();
  await page
    .locator("tbody tr")
    .filter({ hasText: "siteemployee" })
    .getByRole("button", { name: "Project access" })
    .click();
  await page.getByRole("dialog").getByLabel("Operations Test").check();
  await page.getByRole("button", { name: "Save Access", exact: true }).click();
  await page.locator("tbody tr").filter({ hasText: "siteemployee" }).getByRole("button", { name: "Tracking access" }).click();
  const access = page.getByRole("dialog", { name: "Tracking access" });
  await access.getByRole("combobox", { name: "Site" }).selectOption(siteId);
  await access.getByRole("button", { name: /Site Operations/ }).click();
  await access.getByRole("combobox", { name: "Stores access" }).selectOption("edit");
  await access.getByRole("button", { name: "Save tracking access" }).click();
  await login(page, "siteemployee", "Employee@123");
  await page
    .getByLabel("Current project", { exact: true })
    .first()
    .selectOption(siteId);
  await go(page, "/stores");
  await page
    .getByRole("button", { name: "Add Store Usage", exact: true })
    .first()
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Store item", { exact: false })
    .selectOption({ label: "Test Water Pump · 3 HP" });
  await fill(page, { "Quantity used": "2", "Used by / team": "Team A" });
  await save(page);
  await page.reload();
  await expect(page.locator("tbody")).toContainText("2 Nos");
  await page.getByRole("tab", { name: "Inventory", exact: true }).click();
  await expect(
    page
      .locator("tbody tr")
      .filter({ hasText: "Test Water Pump" })
      .locator("td")
      .nth(2),
  ).toHaveText("3");
  await expect(
    page.getByRole("button", { name: "Add Store Item", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit record" })).toHaveCount(
    0,
  );
  await page.getByRole("tab", { name: "Daily usage" }).click();
  await page.getByRole("button", { name: /^Actions for store usage/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("dialog").getByLabel("Used today?").selectOption("No");
  await save(page, true);
  await expect(page.locator("tbody")).toContainText("No");
  await remove(page, "Test Water Pump");
  await login(page);
  await go(page, "/stores");
  await page.getByRole("tab", { name: "Inventory", exact: true }).click();
  await remove(page, "Test Water Pump");
});

test("daily work uses configurable activities and optional quantities", async ({
  page,
}) => {
  await project(page);
  await go(page, "/work");
  await page.getByRole("tab", { name: "Activity types" }).click();
  await page.getByRole("button", { name: "Add Activity Type" }).first().click();
  await fill(page, { "Activity name": "Earthwork", "Default unit": "m³" });
  await save(page);
  await page.getByRole("tab", { name: "Work log" }).click();
  await page
    .getByRole("button", { name: "Add Work Entry", exact: true })
    .first()
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Activity type")
    .selectOption({ label: "Earthwork" });
  await expect(
    page.getByRole("dialog").getByLabel("Unit", { exact: false }),
  ).toHaveValue("m³");
  await fill(page, {
    Quantity: "250",
    Location: "Block A",
    Description: "Footing excavation",
  });
  await page.getByRole("dialog").getByLabel("Status").selectOption("Completed");
  await save(page);
  await expect(
    page.locator(".stat").filter({ hasText: "Activities" }).locator("strong"),
  ).toHaveText("1");
  await expect(page.getByText("Earthwork (m³)", { exact: true })).toBeVisible();
  await page.locator("tbody tr").filter({ hasText: "Footing excavation" }).getByRole("button", { name: /^Actions for work entry/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await fill(page, { Quantity: "" });
  await save(page, true);
  await expect(page.locator("tbody")).toContainText("Footing excavation");
  await remove(page, "Footing excavation");
  await page.getByRole("tab", { name: "Activity types" }).click();
  await page
    .getByRole("button", { name: "Add Activity Type", exact: true }).first()
    .click();
  await fill(page, { "Activity name": "Waterproofing", "Default unit": "m²" });
  await save(page);
  await expect(page.locator("tbody")).toContainText("Waterproofing");
});

test("site expenses retain numbered entries, receipt photos and corrected totals", async ({
  page,
}) => {
  await project(page);
  await go(page, "/accounts");
  await page.getByRole("tab", { name: "Categories" }).click();
  await page.getByRole("button", { name: "Add category", exact: false }).first().click();
  await fill(page, { "Category name": "Diesel" });
  await save(page);
  await page.getByRole("tab", { name: "Expenses" }).click();
  await page
    .getByRole("button", { name: "Add Expense", exact: true })
    .first()
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Category", { exact: false })
    .selectOption({ label: "Diesel" });
  await fill(page, {
    Description: "Test diesel expense",
    Amount: "7600",
    "Paid to": "Fuel Station",
  });
  await page
    .getByLabel("Bill / receipt photo", { exact: true })
    .setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: png });
  await expect(page.getByAltText("Bill / receipt photo preview")).toBeVisible();
  await save(page);
  await expect(page.locator("tbody")).toContainText("SITE-0001");
  await expect(
    page
      .locator(".stat")
      .filter({ hasText: "Total expenses" })
      .locator("strong"),
  ).toHaveText("₹7,600");
  await page.reload();
  await page.getByRole("button", { name: "Preview photo" }).click();
  await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.locator("tbody tr").filter({ hasText: "Test diesel expense" }).getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await fill(page, { Amount: "7000" });
  await save(page, true);
  await expect(
    page
      .locator(".stat")
      .filter({ hasText: "Total expenses" })
      .first()
      .locator("strong"),
  ).toHaveText("₹7,000");
  await page.getByLabel("Filter category").selectOption({ label: "All categories" });
  await page.getByRole("textbox", { name: /Search daily expenses/i }).fill("no-match");
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await page.getByRole("textbox", { name: /Search daily expenses/i }).fill("");
  await remove(page, "Test diesel expense");
});

test("site issues resolve and update dashboard counts with photo and project isolation", async ({
  page,
}) => {
  await project(page);
  await go(page, "/issues");
  await page
    .getByRole("button", { name: "Add Site Issue", exact: true })
    .first()
    .click();
  await fill(page, {
    Title: "Pump breakdown test",
    Description: "Pressure dropped while pumping",
    "Site location": "Block A",
  });
  await page.getByRole("dialog").getByLabel("Severity").selectOption("High");
  await page
    .getByLabel("Issue photo", { exact: true })
    .setInputFiles({ name: "issue.png", mimeType: "image/png", buffer: png });
  await expect(page.getByAltText("Issue photo preview")).toBeVisible();
  await save(page);
  await expect(
    page.locator(".stat").filter({ hasText: "Open issues" }).locator("strong"),
  ).toHaveText("1");
  await go(page, "/dashboard");
  await expect(
    page.locator('.dashboard-standing-section[aria-label="Current open issues"] strong'),
  ).toHaveText("1");
  await go(page, "/issues");
  await page.getByRole("button", { name: /^Actions for issue/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("dialog").getByLabel("Status").selectOption("Resolved");
  await fill(page, { "Resolution notes": "Hose replaced" });
  await save(page, true);
  await expect(
    page.locator(".stat").filter({ hasText: "Open issues" }).locator("strong"),
  ).toHaveText("0");
  await expect(
    page
      .locator(".stat")
      .filter({ hasText: "Resolved issues" })
      .locator("strong"),
  ).toHaveText("1");
  await page.reload();
  await expect(page.locator("tbody")).toContainText("Resolved");
  await remove(page, "Pump breakdown test");
});

test("new module pages and phone forms fit and remain usable", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [
    "/stores",
    "/work",
    "/accounts",
    "/issues",
    "/steel",
    "/concrete",
  ]) {
    await go(page, path);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".page-heading button").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
  }
  expect(errors).toEqual([]);
  await go(page, "/stores");
  await page.screenshot({
    path: "test-results/stores-mobile.png",
    fullPage: true,
  });
});
