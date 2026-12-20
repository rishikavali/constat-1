import { expect, test } from "@playwright/test";

test.use({ hasTouch: true });

test("project, filter and form selectors work on desktop and mobile", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const project = page.getByRole("combobox", { name: "Current project" });
  await project.click();
  const projectList = page.getByRole("listbox", { name: "Current project" });
  await expect(projectList).toBeVisible();
  await expect(projectList.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(projectList).toHaveCount(0);
  await expect(project).toBeFocused();

  const standingRange = page.getByRole("button", { name: /^Site standing date range:/ });
  await standingRange.focus();
  await page.keyboard.press("Enter");
  const rangeMenu = page.getByRole("menu", { name: "Site standing date range" });
  await expect(rangeMenu).toBeVisible();
  await rangeMenu.getByRole("menuitem", { name: "7 days" }).click();
  await expect(standingRange).toContainText("7 days");

  await page.setViewportSize({ width: 390, height: 844 });
  await standingRange.click();
  await expect(rangeMenu).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await rangeMenu.getByRole("menuitem", { name: "30 days" }).click();
  await expect(standingRange).toContainText("30 days");

  await page.getByRole("banner").getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await standingRange.click();
  await expect(rangeMenu).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(rangeMenu.getByRole("menuitem", { name: "30 days" })).toHaveAttribute("aria-current", "true");

  await page.goto("/diesel");
  await page.getByRole("button", { name: "Record diesel" }).click();
  const dialog = page.getByRole("dialog");
  const machine = dialog.getByRole("combobox", { name: "Machine" });
  await machine.click();
  await expect(page.getByRole("listbox", { name: "Machine" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(machine).toBeFocused();
  await machine.tap();
  const choices = dialog.getByRole("listbox", { name: /^Machine/ });
  await choices.getByRole("option", { name: "Excavator 01", exact: true }).tap();
  await expect(choices).toHaveCount(0);
  await expect(machine).toHaveValue("machine-1");
});
