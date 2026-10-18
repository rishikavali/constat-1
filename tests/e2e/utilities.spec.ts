import { expect, test } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

async function demoLogin(page: import("@playwright/test").Page) {
  const account = demoAccounts.find((entry) => entry.role === "super_admin")!;
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(account.email);
  await page.locator('input[name="password"]').fill(account.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function clearDemoDailyActivity(page: import("@playwright/test").Page) {
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const data = JSON.parse(localStorage.getItem(key) || "{}");
    data.diesel = [];
    data.attendance = [];
    data.labour = [];
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.reload();
  await expect(page.locator(".empty-illustration").first()).toBeVisible();
}

test("feedback modal keeps text on failure and returns focus on Escape", async ({ page }) => {
  await demoLogin(page);
  const trigger = page.getByRole("button", { name: "Share feedback" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Share feedback" });
  await expect(dialog).toBeVisible();
  const textarea = dialog.getByPlaceholder("Your thoughts, ideas, or suggestions");
  await expect(textarea).toBeFocused();
  await textarea.fill("This demo suggestion should stay in the form.");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(dialog.getByRole("alert")).toContainText("registered account");
  await expect(textarea).toHaveValue("This demo suggestion should stay in the form.");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("Help search, stable article link and reduced-motion state work on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await demoLogin(page);
  await clearDemoDailyActivity(page);
  expect(await page.locator(".empty-illustration").first().evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  await page.getByRole("banner").getByRole("link", { name: "Help" }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole("heading", { name: "Help", exact: true })).toBeVisible();
  await page.getByRole("searchbox", { name: /Search/i }).fill("yesterday");
  const article = page.getByRole("link", { name: /Create, edit and view records/ });
  await expect(article).toBeVisible();
  await expect(article).toHaveAttribute("href", "/help/record-editing-window");
  await article.click();
  await expect(page).toHaveURL(/\/help\/record-editing-window$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Create, edit and view records" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
  await page.getByRole("banner").getByRole("button", { name: "Appearance" }).click();
  expect(await page.locator(".appearance-popover").first().evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  await page.getByRole("radio", { name: "Light" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("banner").getByRole("button", { name: "Share feedback" }).click();
  const modal = page.getByRole("dialog", { name: "Share feedback" });
  await expect(modal).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await modal.getByRole("button", { name: "Cancel" }).click();
});
