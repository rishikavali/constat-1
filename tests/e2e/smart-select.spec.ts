import { expect, test } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

test("project, filter and form selectors work on desktop and mobile", async ({ page }) => {
  const account = demoAccounts.find((entry) => entry.role === "super_admin")!;
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(account.email);
  await page.locator('input[name="password"]').fill(account.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const project = page.getByRole("combobox", { name: "Current project" });
  await project.click();
  const projectList = page.getByRole("listbox", { name: "Current project" });
  await expect(projectList).toBeVisible();
  await expect(projectList.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(projectList).toHaveCount(0);
  await expect(project).toBeFocused();

  const chartMetric = page.getByRole("combobox", { name: "Diesel chart metric" });
  await chartMetric.focus();
  await page.keyboard.press("Enter");
  const chartList = page.getByRole("listbox", { name: "Diesel chart metric" });
  await expect(chartList).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(chartMetric).toHaveValue("cost");

  await page.setViewportSize({ width: 390, height: 844 });
  await chartMetric.click();
  await expect(chartList).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await chartList.getByRole("option", { name: "Filled (L)" }).click();
  await expect(chartMetric).toHaveValue("litres");

  await page.getByRole("banner").getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await chartMetric.click();
  await expect(chartList).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(chartList.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);

  await page.goto("/diesel");
  await page.getByRole("button", { name: "Add Diesel Entry" }).click();
  const dialog = page.getByRole("dialog");
  const machine = dialog.getByRole("combobox", { name: "Machine" });
  await machine.click();
  await expect(page.getByRole("listbox", { name: "Machine" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(machine).toBeFocused();
});
