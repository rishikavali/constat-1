import { expect, test } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

test("System follows the device; Light and Dark persist across pages and reloads", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/demo-login");
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  const admin = demoAccounts.find((account) => account.role === "super_admin");
  expect(admin).toBeDefined();
  await page.getByLabel("Email Address").fill(admin!.email);
  await page.locator('input[name="password"]').fill(admin!.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  const light = page.getByRole("radio", { name: "Light" });
  await light.focus();
  await expect(light).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
  await page.getByRole("radio", { name: "Light" }).focus();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("link", { name: "My Sites" }).first().click();
  await expect(page).toHaveURL(/\/my-sites$/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("radio", { name: "System" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("Dashboard and My Sites fit mobile in both explicit appearances", async ({ page }) => {
  const admin = demoAccounts.find((account) => account.role === "super_admin")!;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();

  for (const appearance of ["Light", "Dark"] as const) {
    await page.getByRole("button", { name: "Appearance", exact: true }).click();
    await page.getByRole("radio", { name: appearance }).click();
    for (const path of ["/dashboard", "/my-sites"]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", appearance.toLowerCase());
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
  }
});
