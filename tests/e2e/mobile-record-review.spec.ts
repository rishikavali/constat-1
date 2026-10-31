import { expect, test } from "@playwright/test";

test("mobile record pages open at their header and Diesel average spans the second row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: "Site accounts" }).click();
  await expect(page).toHaveURL(/\/accounts$/);

  const topVisible = () => page.evaluate(() => {
    const elements = [document.querySelector(".project-bar strong"), document.querySelector(".project-selector select"), document.querySelector("h1")];
    return window.scrollY === 0 && elements.every((element) => {
      if (!element) return false;
      const bounds = element.getBoundingClientRect();
      return bounds.height > 0 && bounds.top >= 0 && bounds.bottom <= innerHeight;
    });
  });
  await expect.poll(topVisible).toBe(true);

  await page.getByRole("link", { name: "ConStat dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: "Diesel", exact: true }).click();
  await expect(page).toHaveURL(/\/diesel$/);
  await expect.poll(topVisible).toBe(true);
  await expect.poll(() => page.locator(".compact-record-stats").evaluate((grid) => {
    const container = grid.getBoundingClientRect();
    const average = grid.lastElementChild!.getBoundingClientRect();
    return Math.abs(average.left - container.left) < 1 && Math.abs(average.right - container.right) < 1;
  })).toBe(true);
});
