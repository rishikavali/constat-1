import { expect, test } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

test("decorative motion pauses without moving content or resetting navigation", async ({ page }) => {
  const admin = demoAccounts.find((entry) => entry.role === "super_admin")!;
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const data = JSON.parse(localStorage.getItem(key) || "{}");
    data.diesel = [];
    data.attendance = [];
    data.labour = [];
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.reload();

  const art = page.locator(".dashboard-section-illustrated .empty-artwork").first();
  const heading = page.getByRole("heading", { name: "Daily activity" });
  await expect(art).toHaveAttribute("data-motion", "playing");
  await page.screenshot({ path: test.info().outputPath("motion-desktop.png") });
  const headingBefore = await heading.boundingBox();
  const artBefore = await art.boundingBox();
  await page.waitForTimeout(350);
  expect(await heading.boundingBox()).toEqual(headingBefore);
  expect(await art.boundingBox()).toEqual(artBefore);
  const object = art.locator(".empty-illustration-object");
  expect(await object.evaluate((node) => getComputedStyle(node).animationPlayState)).toBe("running");
  const movingTransform = await object.evaluate((node) => getComputedStyle(node).transform);
  await page.waitForTimeout(250);
  expect(await object.evaluate((node) => getComputedStyle(node).transform)).not.toBe(movingTransform);

  await art.getByRole("button", { name: "Pause decorative animation" }).click();
  await expect(art).toHaveAttribute("data-motion", "paused");
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const pausedTransform = await object.evaluate((node) => getComputedStyle(node).transform);
  await page.waitForTimeout(250);
  expect(await object.evaluate((node) => getComputedStyle(node).transform)).toBe(pausedTransform);
  await expect.poll(() => page.locator('.empty-artwork[data-motion="playing"]').count()).toBe(0);
  await page.reload();
  await expect(art).toHaveAttribute("data-motion", "paused");
  await art.getByRole("button", { name: "Play decorative animation" }).click();
  await expect(art).toHaveAttribute("data-motion", "playing");

  // Headless Chromium does not hide background tabs, so dispatch the same browser event.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(art).toHaveAttribute("data-motion", "paused");
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(art).toHaveAttribute("data-motion", "playing");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(art).toHaveAttribute("data-motion", "paused");
  await expect(art.getByRole("button", { name: "Animation disabled by reduced motion setting" })).toBeDisabled();
  expect(await art.locator(".empty-illustration-object").evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(art).toHaveAttribute("data-motion", "playing");

  await art.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => art.evaluate((node) => node.getBoundingClientRect().bottom < 0)).toBe(true);
  await expect(art).toHaveAttribute("data-motion", "paused");
  await art.scrollIntoViewIfNeeded();
  await expect(art).toHaveAttribute("data-motion", "playing");

  await page.evaluate(() => { (window as Window & { motionNavMarker?: number }).motionNavMarker = 1; });
  await page.getByRole("link", { name: "My Sites" }).click();
  await expect(page).toHaveURL(/\/my-sites$/);
  expect(await page.evaluate(() => (window as Window & { motionNavMarker?: number }).motionNavMarker)).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await art.scrollIntoViewIfNeeded();
  await expect(art.getByRole("button", { name: "Pause decorative animation" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("motion-mobile.png") });

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "dark"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(art).toHaveAttribute("data-motion", "playing");
  await page.screenshot({ path: test.info().outputPath("motion-dark.png") });
});
