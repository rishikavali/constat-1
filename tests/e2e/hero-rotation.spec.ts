import { expect, test } from "@playwright/test";

const frames = ["building", "road", "bridge", "canal", "box-drain", "railway", "building"];

test("landing hero rotates all six loaded images and loops without shifting", async ({ page }) => {
  test.setTimeout(90000);
  await page.goto("/");
  const hero = page.locator(".hero-construction-visual");
  const active = hero.locator(".hero-rotation-image.is-active");
  const initialBox = await hero.boundingBox();
  expect(initialBox).not.toBeNull();

  for (const frame of frames) {
    await expect(active).toHaveAttribute("src", new RegExp(`constat-hero-${frame}\\.png`), { timeout: 8000 });
    expect(await active.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    expect(await hero.locator(".hero-rotation-image.is-active").count()).toBe(1);
    expect((await hero.boundingBox())?.height).toBe(initialBox?.height);
  }
});

test("mobile hero rotates and reduced motion holds the first image", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const hero = page.locator(".hero-construction-visual");
  await expect(hero.locator(".hero-rotation-image.is-active")).toHaveAttribute("src", /constat-hero-building\.png/);
  await expect(hero.locator(".hero-rotation-image.is-active")).toHaveAttribute("src", /constat-hero-road\.png/, { timeout: 8000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(hero.locator(".hero-rotation-image.is-active")).toHaveAttribute("src", /constat-hero-building\.png/);
  await page.waitForTimeout(5500);
  await expect(hero.locator(".hero-rotation-image.is-active")).toHaveAttribute("src", /constat-hero-building\.png/);
});
