import { expect, test } from "@playwright/test";

async function enterDemo(page: import("@playwright/test").Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Site overview" })).toBeVisible();
}

async function openMenu(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Open account menu" }).click();
  await expect(page.getByRole("menu", { name: "Account menu" })).toBeVisible();
}

// Some pointer environments report no next focus target before click. Keep the
// real pointer activation in the test while reproducing that focusout order.
async function blurWithoutNextTargetOnPress(page: import("@playwright/test").Page, label: string) {
  await page.evaluate((name) => {
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((node) => node.textContent?.trim() === name);
    const anchor = document.querySelector(".account-menu-anchor");
    if (!item || !anchor) throw new Error("Account menu item was not found.");
    item.addEventListener("pointerdown", () => {
      anchor.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    }, { capture: true, once: true });
  }, label);
}

test("account links activate after pointer focusout without a related target", async ({ page }) => {
  await enterDemo(page);
  for (const [label, path, heading] of [
    ["Profile", "/profile", "Profile"],
    ["My Sites", "/my-sites", "My Sites"],
  ]) {
    await openMenu(page);
    await blurWithoutNextTargetOnPress(page, label);
    await page.getByRole("menuitem", { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  await openMenu(page);
  await blurWithoutNextTargetOnPress(page, "Logout");
  await page.getByRole("menuitem", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("account menu keyboard, outside click, logout and sign-in remain usable", async ({ page }) => {
  await enterDemo(page);
  await openMenu(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Account menu" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open account menu" })).toBeFocused();

  await openMenu(page);
  await page.getByRole("heading", { name: "Site overview" }).click();
  await expect(page.getByRole("menu", { name: "Account menu" })).toHaveCount(0);

  await openMenu(page);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("menu", { name: "Account menu" })).toHaveCount(0);

  await openMenu(page);
  await page.keyboard.press("End");
  await expect(page.getByRole("menuitem", { name: "Logout" })).toBeFocused();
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
      await page.getByRole("menuitem", { name: label }).tap();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
    }
    await openMenu(page);
    await page.getByRole("menuitem", { name: "Logout" }).tap();
    await expect(page).toHaveURL(/\/login$/);
  });
});
