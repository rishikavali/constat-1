import { expect, test } from "@playwright/test";

async function enterDemo(page: import("@playwright/test").Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Site standing" })).toBeVisible();
}

async function openMenu(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Open account menu" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

test("pointer click reaches Profile after WebKit focusout before pointerup", async ({ page, browserName }) => {
  test.skip(browserName !== "webkit", "The native focusout sequence is specific to WebKit.");
  await enterDemo(page);
  await openMenu(page);
  await page.evaluate(() => {
    const events: string[] = [];
    for (const type of ["pointerdown", "focusout", "pointerup", "click"]) {
      document.addEventListener(type, (event) => {
        if (event.target instanceof Element && event.target.closest('a[href="/profile"]')) {
          events.push(type);
          sessionStorage.setItem("account-menu-pointer-events", JSON.stringify(events));
        }
      }, true);
    }
  });
  await page.getByRole("dialog").getByRole("link", { name: "Profile" }).click();
  await expect(page).toHaveURL(/\/profile$/);
  const events = await page.evaluate(() => JSON.parse(sessionStorage.getItem("account-menu-pointer-events") ?? "[]"));
  expect(events).toEqual(["pointerdown", "focusout", "pointerup", "click"]);
});

test("Profile, My Sites and Logout activate with pointer clicks", async ({ page }) => {
  await enterDemo(page);
  for (const [label, path, heading] of [
    ["Profile", "/profile", "Profile"],
    ["My Sites", "/my-sites", "My Sites"],
  ]) {
    await openMenu(page);
    await page.getByRole("dialog").getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  await openMenu(page);
  await page.getByRole("dialog").getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("account menu keyboard, outside click, logout and sign-in remain usable", async ({ page }) => {
  await enterDemo(page);
  await openMenu(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open account menu" })).toBeFocused();

  await openMenu(page);
  await page.getByRole("heading", { name: "Site standing" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await openMenu(page);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("dialog").getByRole("link", { name: "My Sites" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Logout" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/login$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile$/);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await enterDemo(page);
});

test.describe("touch account menu", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("Profile, My Sites and Logout activate with touch", async ({ page }) => {
    await enterDemo(page);
    for (const [label, path] of [["Profile", "/profile"], ["My Sites", "/my-sites"]]) {
      await openMenu(page);
      await page.getByRole("dialog").getByRole("link", { name: label }).tap();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
    }
    await openMenu(page);
    await page.getByRole("dialog").getByRole("button", { name: "Logout" }).tap();
    await expect(page).toHaveURL(/\/login$/);
  });
});
