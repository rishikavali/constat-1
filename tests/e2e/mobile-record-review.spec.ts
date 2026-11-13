import { expect, test } from "@playwright/test";

test("mobile record pages open at their header and Diesel average spans the second row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Expand Accounts" }).click();
  await page.getByRole("link", { name: "Daily Expenses", exact: true }).click();
  await expect(page).toHaveURL(/\/accounts$/);

  const topVisible = async () => {
    const elements = [
      page.locator(".project-bar .company-display strong"),
      page.getByRole("combobox", { name: "Current project" }).first(),
      page.locator("main h1"),
    ];
    const bounds = await Promise.all(elements.map(element => element.boundingBox()));
    const scrollY = await page.evaluate(() => window.scrollY);
    return scrollY === 0 && bounds.every(box => box && box.height > 0 && box.y >= 0 && box.y + box.height <= 844);
  };
  await expect.poll(topVisible).toBe(true);

  await page.getByRole("link", { name: "ConStat dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.locator("aside.sidebar")).toBeVisible();
  await page.getByRole("button", { name: "Expand Machinery" }).click();
  await page.getByRole("link", { name: "Diesel Log", exact: true }).click();
  await expect(page).toHaveURL(/\/diesel$/);
  await expect.poll(topVisible).toBe(true);
  await expect.poll(() => page.locator(".compact-record-stats").evaluate((grid) => {
    const container = grid.getBoundingClientRect();
    const average = grid.lastElementChild!.getBoundingClientRect();
    return Math.abs(average.left - container.left) < 1 && Math.abs(average.right - container.right) < 1;
  })).toBe(true);
});
