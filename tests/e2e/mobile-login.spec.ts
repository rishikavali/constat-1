import { expect, test } from "@playwright/test";

test.use({ browserName: "webkit", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("mobile login fields remain readable and usable through focus and validation", async ({ page }) => {
  await page.goto("/login");
  const email = page.locator('input[name="identifier"]');
  const password = page.locator('input[name="password"]');
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const metrics = await page.evaluate(() => ({
      emailSize: Number.parseFloat(getComputedStyle(document.querySelector<HTMLInputElement>('input[name="identifier"]')!).fontSize),
      passwordSize: Number.parseFloat(getComputedStyle(document.querySelector<HTMLInputElement>('input[name="password"]')!).fontSize),
      viewport: document.querySelector<HTMLMetaElement>('meta[name="viewport"]')?.content ?? "",
      overflow: document.documentElement.scrollWidth > innerWidth,
    }));
    expect(metrics.emailSize, `${width}px email`).toBeGreaterThanOrEqual(16);
    expect(metrics.passwordSize, `${width}px password`).toBeGreaterThanOrEqual(16);
    expect(metrics.viewport).toContain("width=device-width");
    expect(metrics.viewport).not.toMatch(/user-scalable=no|maximum-scale=1/);
    expect(metrics.overflow, `${width}px`).toBe(false);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await email.tap();
  await expect(email).toBeFocused();
  await password.tap();
  await expect(password).toBeFocused();
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page.getByText("Enter your email address.")).toBeVisible();
  await expect(page.getByText("Enter your password.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test("login button stays reachable when a mobile visual viewport shrinks", async ({ page }) => {
  await page.addInitScript(() => {
    const viewport = Object.assign(new EventTarget(), { width: 390, height: 844, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
  });
  await page.goto("/login");
  const password = page.locator('input[name="password"]');
  await password.click();
  await page.evaluate(() => {
    const viewport = window.visualViewport as VisualViewport & { height: number };
    viewport.height = 430;
    viewport.dispatchEvent(new Event("resize"));
  });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(844);
  const reachability = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const button = document.querySelector<HTMLButtonElement>('.auth-form-wrap form > button[type="submit"]')!;
    return { buttonBottom: button.getBoundingClientRect().bottom,
      visibleBottom: window.visualViewport!.offsetTop + window.visualViewport!.height,
      scrollY: window.scrollY, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  expect(reachability.scrollY).toBeGreaterThan(0);
  expect(reachability.buttonBottom).toBeLessThanOrEqual(reachability.visibleBottom);
  expect(reachability.overflow).toBe(false);

  await password.evaluate((field) => field.blur());
  await page.evaluate(() => {
    const viewport = window.visualViewport as VisualViewport & { height: number };
    viewport.height = 844;
    viewport.dispatchEvent(new Event("resize"));
  });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBe(844);
});
