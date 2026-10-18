import { expect, test } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

test("Light is the default on a dark device; manual Light and Dark persist", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  for (const path of ["/", "/login", "/signup", "/signup/employee", "/demo-login"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-appearance", "light");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await page.locator("html").evaluate((element) => getComputedStyle(element).colorScheme)).toBe("light");
  }

  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "system"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.locator("html").evaluate((element) => getComputedStyle(element).colorScheme)).toBe("light");
  expect(await page.locator('input[name="password"]').evaluate((element) => getComputedStyle(element).colorScheme)).toBe("light");

  const admin = demoAccounts.find((account) => account.role === "super_admin");
  expect(admin).toBeDefined();
  await page.getByLabel("Email Address").fill(admin!.email);
  await page.locator('input[name="password"]').fill(admin!.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(page.getByRole("radio", { name: "System" })).toHaveCount(0);
  const light = page.getByRole("radio", { name: "Light" });
  await expect(light).toBeChecked();
  await page.getByRole("radio", { name: "Dark" }).focus();
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/my-sites");
  await expect(page).toHaveURL(/\/my-sites$/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  await page.getByRole("radio", { name: "Dark" }).focus();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Expand sidebar" }).click();

  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  await page.getByRole("radio", { name: "Light" }).focus();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("radio", { name: "Light" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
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
