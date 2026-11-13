import { Page, expect } from "@playwright/test";
export async function login(
  page: Page,
  identifier = "superadmin",
  password = "Admin@123",
  target = "/dashboard",
) {
  const demoRole = ["superadmin", "admin@constat.in"].includes(identifier)
    ? "Super Admin"
    : ["siteemployee", "employee@constat.in"].includes(identifier)
      ? "Employee"
      : null;
  await page.goto(demoRole ? "/demo-login" : "/login");
  if (!new URL(page.url()).pathname.startsWith(demoRole ? "/demo-login" : "/login")) {
    await page.getByRole("button", { name: "Open account menu" }).click();
    await page.getByRole("button", { name: "Logout", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto(demoRole ? "/demo-login" : "/login");
  }
  if (demoRole) {
    await page.getByRole("button", { name: `Explore as ${demoRole}` }).click();
  } else {
    await page.getByRole("textbox", { name: /Email Address/ }).fill(identifier);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Login", exact: true }).click();
  }
  await expect(page).toHaveURL(new RegExp(`${target}$`));
  if (target === "/dashboard") {
    await expect(page.getByRole("heading", { name: "Site standing" })).toBeVisible();
  }
}

export async function setReportingPreset(page: Page, preset: "Today" | "7 days" | "30 days" | "All time" | "Custom") {
  const mobile = page.getByRole("button", { name: /^Date range:/ });
  if ((page.viewportSize()?.width ?? 1440) <= 650) {
    await mobile.waitFor({ state: "visible" });
    await mobile.click();
    const sheet = page.getByRole("dialog", { name: "Date range" });
    await sheet.getByRole("radio", { name: preset, exact: true }).check();
    if (preset !== "Custom") await sheet.getByRole("button", { name: "Apply" }).click();
    return sheet;
  }
  await page.getByRole("combobox", { name: "Date range" }).selectOption(preset);
  return null;
}
