import { test, expect, Page } from "@playwright/test";
import { addWorkItem, login, openWorkEntry, setTrackingPermission } from "./helpers";
import type { Database } from "../../src/lib/models";
import type { AuthDatabase } from "../../src/lib/auth-models";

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
async function save(page: Page, action = "Save record") {
  await page
    .getByRole("dialog")
    .getByRole("button", {
      name: action,
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
async function fill(page: Page, values: Record<string, string>) {
  for (const [k, v] of Object.entries(values))
    await page.getByRole("dialog").getByLabel(k, { exact: false }).fill(v);
}
async function viewRecord(page: Page, text: string) {
  const row = page.getByRole("row").filter({ hasText: text });
  await row.getByRole("button", { name: /^View / }).click();
  return page.getByRole("dialog");
}
async function remove(page: Page, text: string) {
  const details = await viewRecord(page, text);
  await details.getByRole("button", { name: "Delete record", exact: true }).click();
  const confirmation = page.getByRole("alertdialog");
  await confirmation.getByRole("button", { name: "Delete record", exact: true }).click();
  await expect(confirmation).toBeHidden();
  await expect(details).toBeHidden();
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

test("configured steel entries share site inventory and retain corrected history", async ({ page }) => {
  await project(page);
  await go(page, "/tracking-groups/Materials");
  await page.getByRole("button", { name: "Add material", exact: true }).first().click();
  const material = page.getByRole("dialog", { name: "Add material" });
  await material.getByLabel("Material name").fill("QA Steel");
  await material.getByRole("combobox", { name: /^Unit/ }).selectOption("tonnes");
  await save(page, "Add material");
  const steel = page.getByRole("region", { name: "QA Steel", exact: true });
  await steel.getByRole("link", { name: "QA Steel", exact: true }).click();
  await expect(page).toHaveURL(/\/custom-tracking\//);
  const register = page.url();
  for (const [kind, quantity] of [["Received", "20"], ["Consumed", "7"]]) {
    await page.getByRole("button", { name: "Add entry", exact: true }).first().click();
    await page.getByRole("dialog").getByLabel("Transaction type").selectOption(kind);
    await fill(page, { Quantity: quantity });
    await save(page);
  }
  const inventory = page.getByRole("region", { name: "Material inventory", exact: true });
  const stock = inventory.getByRole("row", { name: /QA Steel/ });
  await go(page, "/dashboard");
  await expect(stock.getByRole("cell").nth(3)).toHaveText("13");
  await page.goto(register);
  const consumed = await viewRecord(page, "Consumed");
  await consumed.getByRole("button", { name: "Edit record" }).click();
  await fill(page, { Quantity: "5" });
  await save(page);
  await go(page, "/dashboard");
  await expect(stock.getByRole("cell").nth(3)).toHaveText("15");
  await page.goto(register);
  const corrected = await viewRecord(page, "Consumed");
  await expect(corrected.getByRole("definition").filter({ hasText: /^5\s*tonnes$/ })).toBeVisible();
  await expect(corrected.getByRole("button", { name: "Delete record" })).toHaveCount(0);
});

test("legacy steel and material registers share inventory through edits and deletion", async ({ page }) => {
  await project(page);
  const siteId = await page.getByRole("combobox", { name: "Current project" }).inputValue();
  await page.evaluate(projectId => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    db.projects.find(site => site.id === projectId)!.legacyMaterialDefaults = true;
    localStorage.setItem(key, JSON.stringify(db));
  }, siteId);
  await go(page, "/materials");
  await page.getByRole("button", { name: "Add Material Transaction", exact: true }).first().click();
  const transaction = page.getByRole("dialog");
  await transaction.getByRole("combobox", { name: /^Material/ }).selectOption("Steel");
  await transaction.getByLabel("Transaction type").selectOption("Received");
  await fill(page, { Quantity: "20" });
  await save(page);
  await go(page, "/steel");
  await page.getByRole("button", { name: "Add Steel Entry", exact: true }).first().click();
  await transaction.getByLabel("Transaction type").selectOption("Consumed");
  await fill(page, { Quantity: "7" });
  await save(page);
  const stock = page.getByRole("region", { name: "Material inventory", exact: true })
    .getByRole("row", { name: /^Steel/ }).getByRole("cell").nth(3);
  await go(page, "/dashboard");
  await expect(stock).toHaveText("13");
  await go(page, "/steel");
  const consumed = await viewRecord(page, "Consumed");
  await consumed.getByRole("button", { name: "Edit record" }).click();
  await fill(page, { Quantity: "5" });
  await save(page, "Save changes");
  await go(page, "/dashboard");
  await expect(stock).toHaveText("15");
  await go(page, "/steel");
  await remove(page, "Consumed");
  await go(page, "/dashboard");
  await expect(stock).toHaveText("20");
});

test("store admin and employee workflows preserve three owned pumps after two are used", async ({ page }) => {
  await project(page);
  await go(page, "/stores");
  await page.getByRole("tab", { name: "Items", exact: true }).click();
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await fill(page, { "Item name": "Test Water Pump" });
  await save(page, "Add item");
  const siteId = await page.getByRole("combobox", { name: "Current project" }).inputValue();
  await page.goto("/users");
  await page.getByRole("tab", { name: "Site Access", exact: true }).click();
  const employee = page.getByRole("row").filter({ hasText: "siteemployee" });
  await employee.getByRole("button", { name: "Project access", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Operations Test").check();
  await save(page, "Save Access");
  await employee.getByRole("button", { name: "Tracking access", exact: true }).click();
  const access = page.getByRole("dialog", { name: "Tracking access" });
  await access.getByRole("combobox", { name: "Site", exact: true }).selectOption(siteId);
  await access.getByRole("button", { name: /Site Operations/ }).click();
  await setTrackingPermission(access, "Stores", "View & edit");
  await save(page, "Save tracking access");
  // The editor controls both Stores records together. Exercise an existing
  // split grant where the employee can log usage and only view inventory.
  await page.evaluate(projectId => {
    const key = "constat.accounts.v1";
    const auth: AuthDatabase = JSON.parse(localStorage.getItem(key)!);
    const staff = auth.users.find(user => user.username === "siteemployee")!;
    const grant = auth.memberships.find(member => member.projectId === projectId && member.userId === staff.id)!;
    grant.trackingMetricIds = grant.trackingMetricIds!.filter(metric => metric !== "store-items");
    localStorage.setItem(key, JSON.stringify(auth));
  }, siteId);
  await page.reload();

  await login(page, "siteemployee");
  await page.getByRole("combobox", { name: "Current project" }).selectOption(siteId);
  await go(page, "/stores?tab=usage");
  await page.getByRole("button", { name: "Record usage", exact: true }).first().click();
  const usage = page.getByRole("dialog", { name: "Record usage" });
  await usage.getByRole("combobox", { name: /^Item/ }).selectOption({ label: "Test Water Pump" });
  await usage.getByRole("combobox", { name: /^Usage/ }).selectOption("Yes");
  await save(page, "Save usage");

  // These legacy fields are still displayed and preserved, though new forms
  // record item status and daily usage without counts.
  await page.evaluate((projectId) => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const pump = db.storeItems.find(item => item.projectId === projectId && item.name === "Test Water Pump")!;
    const mark = db.storeUsage.find(entry => entry.projectId === projectId && entry.storeItemId === pump.id)!;
    Object.assign(pump, { totalQuantity: 3, unit: "Nos", specification: "3 HP" });
    Object.assign(mark, { quantity: 2, team: "Team A" });
    localStorage.setItem(key, JSON.stringify(db));
  }, siteId);
  await page.reload();
  let details = await viewRecord(page, "Test Water Pump");
  await expect(details).toContainText("Used");
  await expect(details).toContainText("Quantity used");
  await expect(details.getByText("2", { exact: true })).toBeVisible();
  await expect(details).toContainText("Team A");
  await details.getByRole("button", { name: "Edit record" }).click();
  await page.getByRole("dialog", { name: "Edit usage" }).getByRole("combobox", { name: /^Usage/ }).selectOption("No");
  await save(page, "Save usage");
  details = await viewRecord(page, "Test Water Pump");
  await expect(details).toContainText("Not used");
  await expect(details.getByText("2", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Close", exact: true }).last().click();

  await page.getByRole("tab", { name: "Items", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add item", exact: true })).toHaveCount(0);
  details = await viewRecord(page, "Test Water Pump");
  await expect(details).toContainText("3 Nos");
  await expect(details).toContainText("3 HP");
  await expect(details.getByRole("button", { name: "Edit record" })).toHaveCount(0);
  await expect(details.getByRole("button", { name: "Delete record" })).toHaveCount(0);
  await details.getByRole("button", { name: "Close", exact: true }).last().click();

  await page.getByRole("tab", { name: "Usage", exact: true }).click();
  await remove(page, "Test Water Pump");
  await login(page);
  await page.getByRole("combobox", { name: "Current project" }).selectOption(siteId);
  await go(page, "/stores");
  await page.getByRole("tab", { name: "Items", exact: true }).click();
  await remove(page, "Test Water Pump");
  await expect(page.getByRole("row", { name: /Test Water Pump/ })).toHaveCount(0);
});

test("daily work records a configured activity and keeps quantity-free diary entries", async ({ page }) => {
  await project(page);
  await go(page, "/work-log");
  await addWorkItem(page, "Earthwork", "m³");
  const entry = await openWorkEntry(page, "Earthwork");
  await entry.getByRole("spinbutton", { name: /Quantity executed.*m³/ }).fill("250");
  await entry.getByRole("textbox", { name: "Remarks" }).fill("Block A footing excavation");
  await save(page, "Save entry");
  const details = await viewRecord(page, "Earthwork");
  await expect(details).toContainText("250 m³");
  await expect(details).toContainText("Block A footing excavation");

  await go(page, "/daily-work-notes");
  await page.getByRole("button", { name: "Add daily note", exact: true }).first().click();
  const diary = page.getByRole("dialog", { name: "Add Work Diary" });
  await expect(diary.getByRole("spinbutton", { name: /Quantity/ })).toHaveCount(0);
  await diary.getByRole("textbox", { name: "Work 1 *" }).fill("Footing excavation at Block A");
  await save(page);
  await go(page, "/work-activities");
  const work = page.getByRole("region", { name: "Work Sheet", exact: true });
  await expect(work.getByRole("row", { name: /Earthwork/ })).toContainText(/250\s*m³/);
  const diarySummary = page.getByRole("region", { name: "Work Diary", exact: true });
  await diarySummary.getByRole("link", { name: /Footing excavation at Block A/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit record" }).click();
  const editDiary = page.getByRole("dialog", { name: "Edit Work Diary" });
  await editDiary.getByRole("textbox", { name: "Work 1 *" }).fill("Footing excavation completed");
  await save(page);
  await expect(page.getByRole("row", { name: /Footing excavation completed/ })).toBeVisible();
  await remove(page, "Footing excavation completed");
  await expect(page.getByRole("row", { name: /Footing excavation completed/ })).toHaveCount(0);

  await go(page, "/work-log");
  await addWorkItem(page, "Waterproofing", "m²");
  await page.getByRole("tab", { name: "Work items", exact: true }).click();
  await expect(page.getByRole("row", { name: /Waterproofing/ })).toContainText("m²");
});

test("site expenses retain numbered entries, receipt photos and corrected totals", async ({
  page,
}) => {
  await project(page);
  await go(page, "/accounts");
  await page
    .getByRole("button", { name: "Record expense", exact: true })
    .first()
    .click();
  await fill(page, {
    Description: "Test diesel expense",
    Amount: "7600",
  });
  const saveExpense = page.getByRole("dialog").getByRole("button", { name: "Save expense" });
  await expect(saveExpense).toBeDisabled();
  await page
    .getByLabel("Bill photo or PDF", { exact: true })
    .setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: png });
  await saveExpense.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View expense SITE-0001" })).toBeVisible();
  await expect(page.locator(".daily-expenses-table tfoot")).toContainText("₹7,600");
  await page.reload();
  const details = await viewRecord(page, "Test diesel expense");
  await details.getByRole("button", { name: /Open.*bill/i }).click();
  const bill = page.getByRole("dialog", { name: /Expense bill/i });
  await expect(bill.getByRole("img")).toBeVisible();
  await bill.getByRole("button", { name: "Close", exact: true }).last().click();
  await details.getByRole("button", { name: "Edit record" }).click();
  await fill(page, { Amount: "7000" });
  await saveExpense.click();
  await expect(page.locator(".daily-expenses-table tfoot")).toContainText("₹7,000");
  await expect(page.getByRole("button", { name: "View expense SITE-0001" })).toBeVisible();
  await page.getByRole("textbox", { name: /Search expenses/i }).fill("no-match");
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await page.getByRole("textbox", { name: /Search expenses/i }).fill("");
  await remove(page, "Test diesel expense");
});

test("site issues retain a historical attachment through resolution and stay site-scoped", async ({ page }) => {
  await project(page);
  const siteId = await page.getByRole("combobox", { name: "Current project" }).inputValue();
  await go(page, "/issues");
  await page.getByRole("button", { name: "Report issue", exact: true }).first().click();
  await fill(page, { Issue: "Pump breakdown test", Details: "Pressure dropped while pumping" });
  await save(page, "Report issue");
  await page.evaluate(({ projectId, photo }) => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    db.issues.find(issue => issue.projectId === projectId && issue.title === "Pump breakdown test")!.photo = photo;
    localStorage.setItem(key, JSON.stringify(db));
  }, { projectId: siteId, photo: `data:image/png;base64,${png.toString("base64")}` });
  await page.reload();
  let details = await viewRecord(page, "Pump breakdown test");
  await expect(details.getByText("Saved attachment", { exact: true })).toBeVisible();
  await expect(details.getByRole("img")).toBeVisible();
  await details.getByRole("button", { name: "Close", exact: true }).last().click();

  await go(page, "/dashboard");
  const openIssues = page.getByRole("region", { name: "Currently open issues", exact: true });
  await expect(openIssues.locator(".summary-measure strong")).toHaveText("1");
  const site = page.getByRole("combobox", { name: "Current project" });
  await site.selectOption("project-demo");
  await go(page, "/issues");
  await expect(page.getByRole("row", { name: /Pump breakdown test/ })).toHaveCount(0);
  await site.selectOption(siteId);
  details = await viewRecord(page, "Pump breakdown test");
  await details.getByRole("button", { name: "Mark resolved", exact: true }).click();
  const resolution = page.getByRole("dialog", { name: "Resolve issue" });
  await resolution.getByLabel("Resolution note").fill("Hose replaced");
  await resolution.getByRole("button", { name: "Mark resolved", exact: true }).click();
  await expect(resolution).toBeHidden();
  await details.getByRole("button", { name: "Close", exact: true }).last().click();
  await go(page, "/dashboard");
  await expect(openIssues.locator(".summary-measure strong")).toHaveText("0");
  await go(page, "/issues");
  await page.getByRole("tab", { name: /Resolved 1/ }).click();
  details = await viewRecord(page, "Pump breakdown test");
  await expect(details).toContainText("Hose replaced");
  await expect(details.getByRole("img")).toBeVisible();
  await details.getByRole("button", { name: "Close", exact: true }).last().click();
  await remove(page, "Pump breakdown test");
});

test("new module pages and phone forms fit and remain usable", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, action] of [
    ["/stores", "Add item"],
    ["/work-log", "Add entry"],
    ["/accounts", "Record expense"],
    ["/issues", "Report issue"],
    ["/steel", "Add Steel Entry"],
    ["/concrete", "Add Concrete Entry"],
  ]) {
    await go(page, path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: action, exact: true }).first().click();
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
