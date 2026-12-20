import { expect, test } from "@playwright/test";
import { login } from "./helpers";

for (const width of [1440, 390]) {
  test(`Workspace and its menus stay usable above scrolled registers and Dashboard at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 560 });
    await login(page);
    const topbar = page.locator(".topbar");
    const site = page.getByRole("combobox", { name: "Current project" });
    const company = page.locator(".desktop-company-name:visible, .project-bar .company-display strong:visible");
    const account = page.getByRole("button", { name: "Open account menu" });
    const scrollDown = () => page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      return window.scrollY;
    });
    const checkWorkspace = async (scroll: number) => {
      expect(scroll).toBeGreaterThan(100);
      expect((await topbar.boundingBox())!.y).toBe(0);
      for (const control of [company, site, account]) await expect(control).toBeInViewport({ ratio: 1 });
      await site.click();
      const options = page.getByRole("listbox", { name: "Current project" });
      const selected = options.getByRole("option", { name: "Residential Tower — Hyderabad, Telangana" });
      await expect(selected).toHaveAttribute("aria-selected", "true");
      await expect(options).toBeInViewport({ ratio: 1 });
      await expect(selected.locator("span")).toBeInViewport({ ratio: 1 });
      await expect(selected.locator("svg")).toBeInViewport({ ratio: 1 });
      await selected.click({ trial: true });
      await page.keyboard.press("Escape");
      await expect(options).toBeHidden();
      await account.click();
      const menu = page.getByRole("dialog");
      const profile = menu.getByRole("link", { name: "Profile" });
      // A trial click retried during the opening animation can scroll the page to center the link.
      await menu.evaluate(async el => { await Promise.all(el.getAnimations().map(animation => animation.finished)); });
      await expect(profile).toBeInViewport({ ratio: 1 });
      await profile.click({ trial: true });
      await page.keyboard.press("Escape");
      await expect(profile).toBeHidden();
      expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
    };

    await checkWorkspace(await scrollDown());
    await expect(page.locator(".dashboard-standing-header")).not.toContainText(/Residential Tower|Hyderabad|Telangana/);
    for (const path of ["/daily-machinery-usage", "/diesel"]) {
      await page.goto(`${path}?period=All+time`);
      await expect(page.locator(".record-table-frame tbody tr").nth(8)).toBeVisible();
      const moving = page.locator(".register-header h1, .register-toolbar, .record-table-frame thead");
      const positions = () => moving.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
      const before = await positions();
      expect(before).toHaveLength(3);
      const scroll = await scrollDown();
      await checkWorkspace(scroll);
      const after = await positions();
      after.forEach((top, index) => expect(Math.abs(before[index] - top - scroll)).toBeLessThan(1));
      await page.screenshot({ path: info.outputPath(`${path.slice(1)}-${width}.png`) });
    }
  });
}

test("workspace header keeps saved company and site labels readable across site switches", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    db.companies[0].name = "Parikrithi Infrastructure Private Limited";
    const first = db.projects[0];
    first.name = "HLB-PRED";
    first.location = "Nakkapally";
    db.projects.push({ ...first, id: "header-veenavanka", name: "RnB-HLB", location: "Veenavanka" });
    db.projects.push({ ...first, id: "header-long-site", name: "Very long project name with multiple construction phases", location: "An unusually long site location for mobile verification" });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.reload();

  await page.setViewportSize({ width: 1440, height: 900 });
  const company = page.locator(".desktop-company-name");
  await expect(company).toHaveText("Parikrithi Infrastructure Private Limited");
  expect(await company.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const desktopSite = page.locator(".desktop-project-selector .smart-select-display");
  await expect(desktopSite).toHaveText("HLB-PRED — Nakkapally");
  expect(await desktopSite.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  const selector = page.getByRole("banner").getByRole("combobox", { name: "Current project" });
  await selector.click();
  const menu = page.getByRole("listbox", { name: "Current project" });
  const selected = menu.getByRole("option", { name: "HLB-PRED — Nakkapally" });
  await expect(selected).toHaveAttribute("aria-selected", "true");
  expect(await selected.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe("nowrap");
  expect((await menu.boundingBox())!.width).toBeGreaterThan((await selector.boundingBox())!.width);
  await menu.getByRole("option", { name: "RnB-HLB — Veenavanka" }).click();
  await expect(desktopSite).toHaveText("RnB-HLB — Veenavanka");

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileCompany = page.locator(".project-bar .company-display strong");
  const mobileSite = page.locator(".project-bar .smart-select-display");
  await expect(mobileCompany).toHaveText("Parikrithi Infrastructure Private Limited");
  await expect(mobileSite).toHaveText("RnB-HLB — Veenavanka");
  const companyBox = (await mobileCompany.boundingBox())!;
  const siteBox = (await mobileSite.boundingBox())!;
  expect(companyBox.y + companyBox.height).toBeLessThan(siteBox.y);
  expect(await mobileSite.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe("nowrap");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.locator(".project-bar").getByRole("combobox", { name: "Current project" }).click();
  const longOption = menu.getByRole("option", { name: /Very long project name/ });
  await expect(longOption).toBeVisible();
  expect(await menu.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  expect((await menu.boundingBox())!.x).toBeGreaterThanOrEqual(0);
  expect((await menu.boundingBox())!.x + (await menu.boundingBox())!.width).toBeLessThanOrEqual(390);
  await menu.getByRole("option", { name: "HLB-PRED — Nakkapally" }).click();
  await expect(mobileSite).toHaveText("HLB-PRED — Nakkapally");
  await page.reload();
  await expect(mobileSite).toHaveText("HLB-PRED — Nakkapally");

  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator(".project-bar").getByRole("combobox", { name: "Current project" }).click();
  await longOption.click({ position: { x: 12, y: 10 } });
  await expect(mobileSite).toHaveText(/Very long project name/);
  await page.reload();
  await expect(mobileSite).toHaveText(/Very long project name/);
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))).toBe(320);
});
