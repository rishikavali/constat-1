import { expect, test } from "@playwright/test";

test("fields stay visually quiet on pointer focus and have a single Tab indicator", async ({ browserName, page }, testInfo) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  for (const route of ["/machinery", "/materials", "/attendance", "/work-log", "/stores", "/issues", "/custom-tracking"]) {
    await page.goto(route);
    const field = page.locator("main input:visible, main select:visible, main textarea:visible").first();
    await expect(field, route).toBeVisible();
    const before = await field.boundingBox();
    await field.click();
    const after = await field.boundingBox();
    const styles = await field.evaluate(element => {
      const css = getComputedStyle(element);
      return { outlineStyle: css.outlineStyle, shadow: css.boxShadow,
        mode: document.documentElement.dataset.fieldFocus };
    });
    expect(styles, route).toEqual({ outlineStyle: "none", shadow: "none", mode: "pointer" });
    expect(after?.width, route).toBe(before?.width);
    expect(after?.height, route).toBe(before?.height);
  }
  await page.goto("/machinery");
  await page.getByRole("button", { name: "View Excavator 01" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit record", exact: true }).click();
  const status = page.getByRole("dialog").getByLabel("Status");
  await expect(status).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  await status.focus();
  await page.screenshot({ path: `/private/tmp/constat-focus-after-${testInfo.project.name || "chromium"}.png` });
  expect(await status.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("none");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  if (browserName === "webkit") await status.focus();
  expect(await status.evaluate(element => ({
    mode: document.documentElement.dataset.fieldFocus,
    active: document.activeElement === element,
    fieldStyle: getComputedStyle(element).outlineStyle,
    wrapperStyle: getComputedStyle(element.parentElement!).outlineStyle,
    wrapperWidth: getComputedStyle(element.parentElement!).outlineWidth,
  }))).toEqual({ mode: "keyboard", active: true, fieldStyle: "none", wrapperStyle: "solid", wrapperWidth: "1px" });
});

test("public login fields retain a quiet pointer state and a keyboard indicator", async ({ page }) => {
  await page.goto("/login");
  const email = page.getByLabel("Email Address");
  await email.click();
  expect(await email.evaluate(element => ({ style: getComputedStyle(element).outlineStyle,
    shadow: getComputedStyle(element).boxShadow }))).toEqual({ style: "none", shadow: "none" });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  expect(await email.evaluate(element => ({ active: document.activeElement === element,
    style: getComputedStyle(element).outlineStyle, width: getComputedStyle(element).outlineWidth })))
    .toEqual({ active: true, style: "solid", width: "1px" });
});
