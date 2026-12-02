import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("public mobile forms keep focused text readable and the checkout form in view", async ({ page }) => {
  for (const path of ["/login", "/signup/employee", "/forgot-password", "/buy", "/subscribe"]) {
    await page.goto(path);
    const sizes = await page.locator("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file])")
      .evaluateAll((fields) => fields.filter((field) => {
        const rect = field.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }).map((field) => parseFloat(getComputedStyle(field).fontSize)));
    expect(sizes.length, `visible fields on ${path}`).toBeGreaterThan(0);
    expect(Math.min(...sizes), `mobile field text on ${path}`).toBeGreaterThanOrEqual(16);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
  }
  const email = page.getByRole("textbox", { name: "Email Address *" });
  await expect(email).toBeVisible();
  const box = await email.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
});

test("mobile workspace shows long site names, compact dates and balanced management tabs", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const longName = "Comprehensive bridge foundation and superstructure construction project";
  await page.evaluate((name) => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    db.projects[0].name = name;
    localStorage.setItem(key, JSON.stringify(db));
  }, longName);
  await page.reload();
  const chosenSite = page.locator(".project-bar .smart-select-display");
  await expect(chosenSite).toContainText(longName);
  await expect(chosenSite).toBeVisible();
  expect(await chosenSite.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe("nowrap");
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px long site`).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("combobox", { name: "Current project" }).click();
  const siteMenu = page.getByRole("listbox", { name: "Current project" });
  await expect(siteMenu).toContainText(longName);
  expect(await siteMenu.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");

  await page.goto("/my-sites");
  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  const addSite = page.getByRole("dialog");
  await addSite.getByRole("textbox", { name: /^(Project|Site) name/ }).fill("Mobile layout fixture");
  await addSite.getByRole("textbox", { name: /^Site location/ }).fill("Demo only");
  await addSite.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("combobox", { name: "Current project" }).click();
  await page.getByRole("listbox", { name: "Current project" })
    .getByRole("option", { name: "Mobile layout fixture — Demo only" }).click();
  await expect(chosenSite).toContainText("Mobile layout fixture — Demo only");
  await page.getByRole("combobox", { name: "Current project" }).click();
  await page.getByRole("listbox", { name: "Current project" })
    .getByRole("option", { name: new RegExp(longName) }).click();

  await page.goto("/attendance");
  await expect(page.getByRole("button", { name: /^Date range:/ })).toBeVisible();
  await expect(page.getByText("Selected period", { exact: true })).toBeHidden();
  await page.goto("/diesel");
  await expect(page.getByRole("button", { name: /^Date range:/ })).toBeVisible();
  await expect(page.getByText("Selected period", { exact: true })).toBeHidden();

  await page.goto("/users");
  const tabs = await page.getByRole("tab").evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top));
  expect(tabs).toHaveLength(4);
  expect(Math.abs(tabs[0] - tabs[1])).toBeLessThan(2);
  expect(Math.abs(tabs[2] - tabs[3])).toBeLessThan(2);
  expect(tabs[2]).toBeGreaterThan(tabs[0]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("banner").getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  const inactiveTab = page.getByRole("tab", { name: "Employees", exact: true });
  await expect(inactiveTab).not.toHaveCSS("background-color", "rgb(255, 255, 255)");
  await inactiveTab.click();
  await expect(inactiveTab).toHaveAttribute("aria-selected", "true");
});
