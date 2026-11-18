import { expect, test } from "@playwright/test";

async function demo(page: import("@playwright/test").Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("Stores saves a partial daily checklist and leaves later items off earlier dates", async ({ page }) => {
  await demo(page);
  await page.goto("/stores");
  await expect(page.getByRole("heading", { name: "Stores", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Inventory|Daily usage/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Add item", exact: true }).first().click();
  const add = page.getByRole("dialog", { name: "Add item" });
  await add.getByRole("textbox", { name: /Item name/ }).fill("Checklist pump");
  await add.getByRole("button", { name: "Add item" }).click();
  const row = page.getByRole("row", { name: /Checklist pump/ });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Used", exact: true }).click();
  await expect(page.getByText(/Unsaved changes/)).toBeVisible();
  await page.getByRole("button", { name: "Save usage" }).click();
  await page.reload();
  await expect(page.getByRole("row", { name: /Checklist pump/ }).getByRole("button", { name: "Used", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/stores-desktop.png` });
  const prior = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await page.getByRole("textbox", { name: "Store usage date" }).fill(prior);
  await expect(page.getByRole("row", { name: /Checklist pump/ })).toHaveCount(0);
});

test("Work Log shows only two destinations and opens saved item entries inside Work Sheet", async ({ page }) => {
  await demo(page);
  await page.locator('a[href*="/work-log?item=demo-earth-work"]').first().click();
  await expect(page.getByRole("dialog", { name: "Earth Work" })).toBeVisible();
  await page.goto("/work-activities");
  await expect(page.locator(".work-log-overview-cards .group-stat-card")).toHaveCount(2);
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/work-log-desktop.png` });
  await expect(page.getByRole("button", { name: "Add work item" })).toHaveCount(0);
  await page.getByRole("link", { name: /Open Work Sheet/ }).click();
  await page.getByRole("button", { name: "Add work item" }).first().click();
  const add = page.getByRole("dialog", { name: "Add work item" });
  await add.getByRole("textbox", { name: /Description of work/ }).fill("QA piling");
  await add.getByRole("combobox", { name: /Unit/ }).click();
  await add.getByRole("listbox", { name: /Unit/ }).getByRole("option", { name: "m³" }).click();
  await add.getByRole("button", { name: "Save work item" }).click();
  await expect(page.getByRole("columnheader", { name: "Sl. No." })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Quantity executed" })).toBeVisible();
  await page.getByRole("button", { name: "QA piling" }).click();
  const entries = page.getByRole("dialog", { name: "QA piling" });
  await expect(entries).toBeVisible();
  await entries.getByRole("button", { name: "Add entry" }).first().click();
  const entry = page.getByRole("dialog", { name: "Add QA piling entry" });
  await entry.getByRole("spinbutton", { name: /Quantity executed/ }).fill("3.5");
  await entry.getByRole("button", { name: "Save entry" }).click();
  await page.reload();
  await expect(page.getByRole("dialog", { name: "QA piling" })).toContainText("3.5 m³");
  const itemId = new URL(page.url()).searchParams.get("item");
  expect(itemId).toBeTruthy();
  await page.getByRole("dialog", { name: "QA piling" }).getByRole("button", { name: "Close" }).first().click();
  await expect(page.getByRole("dialog", { name: "QA piling" })).toBeHidden();
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/work-sheet-desktop.png` });
  await page.goto("/custom-tracking/" + itemId);
  await expect(page).toHaveURL(/\/work-log\?item=/);
});

test("mobile checklist and Work Sheet keep controls and table within the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);
  await page.goto("/stores");
  await expect(page.getByRole("heading", { name: "Stores", level: 1 })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Item" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Usage" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save usage" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/stores-mobile.png` });
  await page.goto("/work-activities");
  await expect(page.locator(".work-log-overview-cards .group-stat-card")).toHaveCount(2);
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/work-log-mobile.png` });
  await page.getByRole("link", { name: /Open Work Sheet/ }).click();
  await expect(page.getByRole("columnheader", { name: "Quantity executed" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/work-sheet-mobile.png` });
});

test("demo employee keeps permitted work entries without Work Log configuration actions", async ({ page }) => {
  await demo(page);
  await page.goto("/data");
  await page.getByRole("button", { name: "Load Sample Data" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout" }).click();
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Employee" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-activities");
  await expect(page.locator(".work-log-overview-cards .group-stat-card")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Add work item" })).toHaveCount(0);
  await page.getByRole("link", { name: /Open Work Sheet/ }).click();
  await expect(page.getByRole("button", { name: "Earth Work", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Earth Work", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Earth Work" }).getByRole("button", { name: "Add entry" }).first()).toBeVisible();
  await page.goto("/daily-work-notes");
  await expect(page.getByRole("button", { name: /Add.*diary/i })).toHaveCount(0);
});
