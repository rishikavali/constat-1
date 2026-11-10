import { expect, test } from "@playwright/test";

test("Manage Metrics keeps search, editing, defaults and recovery behind compact controls", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await expect(page.getByRole("heading", { name: "Manage Metrics" })).toBeVisible();
  await expect(page.getByText("Your site is ready to use. Customize what you track whenever you need.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Load defaults" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add tracking group" })).toHaveClass(/btn-secondary/);
  await expect(page.getByRole("button", { name: /Configure .* group/ })).toHaveCount(0);

  const search = page.getByRole("searchbox", { name: "Search groups and metrics" });
  await search.fill("Diesel Log");
  await expect(page.getByRole("button", { name: /Machinery 2 metrics/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Diesel Log" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Workforce 4 metrics/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search" }).click();

  const machinery = page.getByRole("button", { name: /Machinery 2 metrics/ });
  await page.getByRole("button", { name: "Actions for Machinery group" }).click();
  await expect(machinery).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("menuitem", { name: "Edit group" }).click();
  await expect(page.getByRole("dialog", { name: "Configure tracking group" }).getByLabel("Group name")).toHaveValue("Machinery");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Actions for Machinery group" }).press("Enter");
  await expect(page.getByRole("menuitem", { name: "Edit group" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(machinery).toHaveAttribute("aria-expanded", "false");
  await machinery.click();
  await page.getByRole("button", { name: "Edit fields for Diesel Log" }).click();
  let dialog = page.getByRole("dialog", { name: "Configure tracking metric" });
  await expect(dialog.getByRole("heading", { name: "Fields" })).toBeVisible();
  await expect(dialog.getByLabel("Metric name")).toHaveValue("Diesel Log");
  await expect(dialog.getByLabel("Field name").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Add metric to Machinery" }).click();
  dialog = page.getByRole("dialog", { name: "Add metric" });
  await expect(dialog.getByRole("heading", { name: "Fields" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /Daily Work .* activities/ }).click();
  await page.getByRole("button", { name: "Add work activity" }).click();
  await expect(page.getByRole("dialog", { name: "Add work activity" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Load defaults" }).click();
  await expect(page.getByRole("alertdialog", { name: "Reset tracking metrics to defaults?" })).toBeVisible();
  await expect(page.getByRole("alertdialog").getByText("Remove Earth Work")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /Site Operations 2 metrics/ }).click();
  await page.getByRole("button", { name: "Actions for Stores" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("records will be kept");
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove metric" }).click();
  await page.getByRole("button", { name: "Removed items (1)" }).click();
  await expect(page.getByRole("button", { name: "Restore Stores" })).toBeVisible();
  await page.getByRole("button", { name: "Restore Stores" }).click();
  await expect(page.getByRole("button", { name: "Removed items (0)" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Load defaults" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add tracking group" })).toBeVisible();
});

test("Load defaults adds deleted templates, restores removed defaults and leaves categories alone", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const site = db.projects[0].id;
    const settings = db.trackingWorkspaces.find((row: { projectId: string }) => row.projectId === site) ?? {
      id: site, projectId: site, defaultsVersion: 2, hiddenItems: [], customItems: [],
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    settings.hiddenItems = ["steel", "labour"];
    settings.deletedItems = ["steel"];
    db.trackingWorkspaces = [...db.trackingWorkspaces.filter((row: { projectId: string }) => row.projectId !== site), settings];
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Load defaults" }).click();
  await expect(page.getByRole("alertdialog").getByText("Add Steel")).toBeVisible();
  await expect(page.getByRole("alertdialog").getByText("Restore Labour Count / Day")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset to defaults" }).click();
  await expect(page.locator(".tracking-workspace-notice")).toContainText("default metric");
  await page.getByRole("button", { name: "Materials 4 metrics" }).click();
  await expect(page.getByRole("link", { name: "Steel" })).toBeVisible();
  await page.getByRole("button", { name: "Workforce 4 metrics" }).click();
  await expect(page.getByRole("link", { name: "Labour Count / Day" })).toBeVisible();
  const categories = await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!).accountCategories);
  await page.getByRole("button", { name: "Load defaults" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText("This site already uses the default metrics")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("constat.database.v1")!).accountCategories)).toEqual(categories);
});

test("Load defaults restores a metric removed through its action menu after refresh", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: /Site Operations .* metrics/ }).click();
  await page.getByRole("button", { name: "Actions for Reports / Issues" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove metric" }).click();
  await expect(page.getByRole("button", { name: "Removed items (1)" })).toBeVisible();
  await page.getByRole("button", { name: "Load defaults" }).click();
  await expect(page.getByRole("alertdialog").getByText("Restore Reports / Issues")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset to defaults" }).click();
  await expect(page.locator(".tracking-workspace-notice")).toContainText("default metric");
  await page.reload();
  await page.getByRole("button", { name: /Site Operations .* metrics/ }).click();
  await expect(page.getByRole("link", { name: "Reports / Issues" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Removed items (1)" })).toBeVisible();
  await page.getByRole("button", { name: "Load defaults" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText("This site already uses the default metrics")).toBeVisible();
});
