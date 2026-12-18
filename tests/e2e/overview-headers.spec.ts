import { expect, test } from "@playwright/test";
import { setReportingPreset } from "./helpers";

async function demo(page: import("@playwright/test").Page, role = "Super Admin") {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: `Explore as ${role}` }).click();
  await expect(page).toHaveURL(role === "Employee" ? /\/on-site$/ : /\/dashboard$/);
}

test("compact overview headers keep date filters and primary actions without group menus", async ({ page }) => {
  await demo(page);
  await page.goto("/dashboard");
  const dashboardHeader = page.locator(".dashboard-standing-header");
  await expect(dashboardHeader).toContainText("Site standing");
  await expect(dashboardHeader.getByRole("button", { name: /Actions for/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Site standing date range:/ })).toBeVisible();
  const dashboardGeometry = await page.evaluate(() => {
    const toolbar = document.querySelector(".dashboard-standing-header .register-date-control button")!.getBoundingClientRect();
    const header = document.querySelector(".dashboard-standing-header")!.getBoundingClientRect();
    const results = document.querySelector(".dashboard-standing-results")?.getBoundingClientRect();
    return { inOrder: header.top <= toolbar.top && toolbar.bottom <= header.bottom && (!results || header.bottom <= results.top) };
  });
  expect(dashboardGeometry.inOrder).toBe(true);
  await page.getByRole("button", { name: /^Site standing date range:/ }).click();
  await page.getByRole("menuitem", { name: "30 days" }).click();
  await page.goto("/tracking-groups/Materials");
  const header = page.locator(".register-header");
  await expect(header).toContainText("Materials");
  await expect(header).not.toContainText("Selected period");
  await expect(page.getByRole("button", { name: /^Date range: Today/ })).toBeVisible();
  const geometry = await page.evaluate(() => {
    const heading = document.querySelector(".register-header .page-heading")!.getBoundingClientRect();
    const period = document.querySelector(".register-date-control button")!.getBoundingClientRect();
    const header = document.querySelector(".register-toolbar")!.getBoundingClientRect();
    const card = document.querySelector(".group-stat-card")!.getBoundingClientRect();
    return { headingTop: heading.top, periodTop: period.top, gap: card.top - header.bottom };
  });
  expect(Math.abs(geometry.headingTop - geometry.periodTop)).toBeLessThan(20);
  expect(geometry.gap).toBeGreaterThanOrEqual(12);
  expect(geometry.gap).toBeLessThanOrEqual(25);
  await page.getByRole("button", { name: "About Steel" }).focus();
  await expect(page.getByRole("tooltip")).toContainText("Net movement is received minus consumed");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toBeHidden();
  await expect(header.getByRole("button", { name: /Actions for/ })).toHaveCount(0);
  await expect(header).not.toContainText("Add metric");
  await expect(header).not.toContainText("Manage group");
  await page.locator(".register-toolbar").getByRole("button", { name: "Add material", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Add material", exact: true })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: /^Site standing date range: 30 days/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Site standing date range: 30 days/ })).toBeVisible();
});

test("record headers align the date above the primary action and keep search and action together", async ({ page }) => {
  await demo(page);
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const route of ["/machinery", "/diesel", "/accounts", "/labour", "/daily-work-notes", "/attendance"]) {
      await page.goto(route);
      const toolbar = page.locator(".register-toolbar");
      await expect(toolbar.getByRole("button", { name: /Add|Record|Mark/ })).toBeVisible();
      const positions = await page.evaluate(() => {
        const visible = (selector: string) => [...document.querySelectorAll(selector)]
          .find(element => element.getBoundingClientRect().width > 1)!.getBoundingClientRect();
        const heading = visible(".register-header .page-heading-main");
        const period = visible(".register-date-control .dashboard-standing-filter-trigger");
        const left = visible(".register-toolbar-search");
        const add = visible(".register-toolbar-actions > .btn");
        return {
          dateAligned: Math.abs(period.right - add.right) <= 1 && Math.abs(period.top - heading.top) <= 4,
          rowAligned: Math.abs(left.top - add.top) <= 1 && left.right <= add.left,
          dateHeight: Math.round(period.height),
          actionHeight: Math.round(add.height),
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      expect(positions, `${route} at ${width}px`).toEqual({ dateAligned: true, rowAligned: true, dateHeight: 38, actionHeight: 38, overflow: false });
    }
  }
});

test("standard and custom group headers keep mobile filters without configuration menus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);
  await expect(page.getByRole("button", { name: /^Site standing date range:/ })).toBeVisible();
  const dashboardMobile = await page.evaluate(() => {
    const toolbar = document.querySelector(".dashboard-standing-header .register-date-control button")!.getBoundingClientRect();
    const header = document.querySelector(".dashboard-standing-header")!.getBoundingClientRect();
    return { inOrder: header.top <= toolbar.top && toolbar.bottom <= header.bottom,
      toolbarWidth: toolbar.width, viewportWidth: document.documentElement.clientWidth };
  });
  expect(dashboardMobile.inOrder).toBe(true);
  expect(dashboardMobile.toolbarWidth).toBeLessThanOrEqual(dashboardMobile.viewportWidth);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const site = db.projects[0].id;
    const settings = db.trackingWorkspaces.find((row: { projectId: string }) => row.projectId === site) ?? {
      id: site, projectId: site, defaultsVersion: 2, hiddenItems: [], customItems: [],
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    settings.groups = [...(settings.groups ?? []), { id: "mess", name: "Mess", description: "Review site meals." }];
    db.trackingWorkspaces = [...db.trackingWorkspaces.filter((row: { projectId: string }) => row.projectId !== site), settings];
    localStorage.setItem(key, JSON.stringify(db));
  });
  const pages = [
    ["/tracking-groups/Machinery", "Machinery", ""],
    ["/tracking-groups/Attendance", "Workforce", ""],
    ["/tracking-groups/Materials", "Materials", "Add material"],
    ["/tracking-groups/Accounts", "Accounts", ""],
    ["/work-activities", "Work Log", ""],
    ["/tracking-groups/Site%20Operations", "Site Operations", ""],
    ["/tracking-groups/mess", "Mess", ""],
  ];
  for (const [path, title, add] of pages) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: title, exact: true, level: 1 })).toBeVisible();
    await expect(page.locator(".register-header")).not.toContainText("Selected period");
    const header = page.locator(".register-header");
    await expect(header.getByRole("button", { name: /Actions for/ })).toHaveCount(0);
    await expect(header).not.toContainText("Add metric");
    await expect(header).not.toContainText("Manage group");
    if (add) await expect(page.locator(".register-toolbar").getByRole("button", { name: add, exact: true })).toBeVisible();
    if (["Machinery", "Workforce"].includes(title)) {
      await page.getByRole("button", { name: new RegExp(`^${title} date range:`) }).click();
      await page.getByRole("menuitem", { name: "30 days" }).click();
    } else await setReportingPreset(page, "30 days");
    const dateTrigger = header.locator(".dashboard-standing-filter-trigger");
    for (const theme of ["Light", "Dark"]) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "Appearance" }).click();
      await page.getByRole("radio", { name: theme }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        const pageWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
        expect(pageWidth, `${title} ${theme} ${width}px page overflow`).toBeLessThanOrEqual(width);
        await expect(dateTrigger).toBeVisible();
        const trigger = (await dateTrigger.boundingBox())!;
        expect(trigger.width).toBeGreaterThan(80);
        expect(trigger.width).toBeLessThan(180);
        expect(trigger.x + trigger.width).toBeLessThanOrEqual(width);
      }
    }
    if (add) {
      await page.locator(".register-toolbar").getByRole("button", { name: add, exact: true }).click();
      await expect(page.getByRole("dialog", { name: add, exact: true })).toBeVisible();
      await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    }
  }
  await expect(page.getByRole("button", { name: /^Date range: 30 days/ })).toBeVisible();
});

test("employees cannot open tracking configuration from overviews", async ({ page }) => {
  await demo(page, "Employee");
  await page.goto("/tracking-groups/Materials");
  await expect(page).toHaveURL(/\/on-site\?access=summary/);
  await expect(page.getByRole("status").filter({ hasText: "access to that dashboard or summary" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Actions for Materials group" })).toHaveCount(0);
});
