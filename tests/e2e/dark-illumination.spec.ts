import { expect, test } from "@playwright/test";

for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`Dashboard dark surfaces stay local on ${viewport.name} and Light remains unchanged`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/demo-login");
    await page.getByRole("button", { name: "Explore as Super Admin" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    const appearance = viewport.name === "mobile"
      ? page.getByRole("banner").getByRole("button", { name: "Appearance" })
      : page.locator("aside.sidebar").getByRole("button", { name: "Appearance" });
    await appearance.click();
    await page.getByRole("radio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator(".dashboard-page")).toHaveCSS("background-color", "rgb(0, 0, 0)");
    await expect(page.locator(".dashboard-daily-report")).toHaveCSS("background-color", "rgb(21, 21, 21)");
    await expect(page.locator(".daily-report-workforce-card")).toHaveCSS("background-color", "rgb(0, 0, 0)");
    await expect(page.locator(".dashboard-core-stats .stat").first()).toHaveCSS("background-color", "rgb(21, 21, 21)");
    await page.screenshot({ path: testInfo.outputPath(`dark-dashboard-${viewport.name}.png`), animations: "disabled" });

    const range = page.getByRole("button", { name: /^Site standing date range:/ });
    await range.click();
    const menu = page.getByRole("menu", { name: "Site standing date range" });
    await expect(menu).toBeVisible();
    const menuBox = await menu.boundingBox();
    expect(menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= viewport.width).toBe(true);
    await page.keyboard.press("Escape");
    await expect(range).toBeFocused();

    await page.goto("/my-sites");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.goto("/help");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.goto("/dashboard");
    await appearance.click();
    await page.getByRole("radio", { name: "Light" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator(".dashboard-page")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.locator(".dashboard-daily-report")).toHaveCSS("background-color", "rgb(243, 243, 243)");
    await expect(page.locator(".daily-report-workforce-card")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`light-dashboard-${viewport.name}.png`), animations: "disabled" });
  });
}
