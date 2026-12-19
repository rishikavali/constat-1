import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("Workforce and sidebar search open the same Daily labour count register", async ({ page }) => {
  await login(page);
  const name = "Daily labour count";
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  const link = navigation.getByRole("link", { name, exact: true });
  const openRegister = async () => {
    await expect(link).toHaveAttribute("href", "/labour");
    await link.click();
    await expect(page).toHaveURL(/\/labour$/);
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    await expect(page.locator(".breadcrumb strong.desktop-breadcrumb")).toHaveText(name);
    await expect(page.locator(".register-toolbar").getByRole("button", { name: "Record labour count", exact: true })).toBeVisible();
  };

  await navigation.getByRole("button", { name: "Expand Workforce" }).click();
  await openRegister();
  await navigation.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await navigation.getByRole("searchbox", { name: "Search tracking groups and metrics" }).fill(name);
  await navigation.getByRole("button", { name: "Expand Workforce" }).click();
  await expect(navigation.getByRole("link", { name: "Daily Attendance", exact: true })).toHaveCount(0);
  await openRegister();
});

test("group names navigate without opening children on desktop and mobile", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Add group" }).click();
  await page.getByLabel("Group name").fill("Sidebar QA group");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.getByRole("button", { name: "Add tracker to Sidebar QA group" }).click();
  const tracker = page.getByRole("dialog", { name: "Add custom tracker" });
  await tracker.getByRole("textbox", { name: "Tracker name *" }).fill("QA entry");
  await tracker.getByRole("button", { name: "Add tracker" }).click();
  await page.goto("/dashboard");

  const sidebar = page.locator("aside.sidebar");
  const materials = sidebar.locator('a.nav-group-page-link[href="/tracking-groups/Materials"]');
  const steel = sidebar.getByRole("link", { name: "Steel", exact: true });
  await expect(sidebar.getByRole("button", { name: "Expand Materials" })).toHaveAttribute("aria-expanded", "false");
  await materials.click();
  await expect(page).toHaveURL(/\/tracking-groups\/Materials$/);
  await expect(sidebar.getByRole("button", { name: "Expand Materials" })).toHaveAttribute("aria-expanded", "false");
  await expect(steel).toBeHidden();
  await sidebar.getByRole("button", { name: "Expand Materials" }).click();
  await expect(steel).toBeVisible();
  await expect(page).toHaveURL(/\/tracking-groups\/Materials$/);
  await materials.click();
  await expect(sidebar.getByRole("button", { name: "Collapse Materials" })).toHaveAttribute("aria-expanded", "true");
  await sidebar.getByRole("button", { name: "Collapse Materials" }).click();
  await expect(steel).toBeHidden();

  const custom = sidebar.getByRole("link", { name: "Sidebar QA group", exact: true });
  await custom.click();
  await expect(page).toHaveURL(/\/tracking-groups\/[^/]+$/);
  await expect(sidebar.getByRole("button", { name: "Expand Sidebar QA group" })).toHaveAttribute("aria-expanded", "false");
  await sidebar.getByRole("button", { name: "Expand Sidebar QA group" }).click();
  await expect(sidebar.getByRole("link", { name: "QA entry" })).toBeVisible();
  await sidebar.getByRole("button", { name: "Collapse Sidebar QA group" }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await materials.click();
  await expect(page).toHaveURL(/\/tracking-groups\/Materials$/);
  await expect(sidebar).not.toHaveClass(/is-open/);
  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await expect(sidebar.getByRole("button", { name: "Expand Materials" })).toHaveAttribute("aria-expanded", "false");
  await sidebar.getByRole("button", { name: "Expand Materials" }).click();
  await expect(steel).toBeVisible();
  await expect(page).toHaveURL(/\/tracking-groups\/Materials$/);
  await sidebar.getByRole("button", { name: "Collapse Materials" }).click();
  await expect(steel).toBeHidden();
  await custom.click();
  await expect(sidebar).not.toHaveClass(/is-open/);
  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await expect(sidebar.getByRole("button", { name: "Expand Sidebar QA group" })).toHaveAttribute("aria-expanded", "false");
  await sidebar.getByRole("button", { name: "Expand Sidebar QA group" }).click();
  await expect(sidebar.getByRole("link", { name: "QA entry" })).toBeVisible();
});
