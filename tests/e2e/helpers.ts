import { Page, expect } from "@playwright/test";
export async function login(
  page: Page,
  identifier = "superadmin",
  password = "Admin@123",
  target = "/dashboard",
) {
  await page.goto("/login");
  if (!new URL(page.url()).pathname.startsWith("/login")) {
    await page.getByRole("button", { name: "Open account menu" }).click();
    await page.getByRole("button", { name: "Logout", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
  }
  await page.getByLabel("Email Address").fill(identifier);
  await page.getByLabel("Password", { exact: false }).fill(password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${target}$`));
  await expect(page.locator(".loading")).toHaveCount(0);
}
