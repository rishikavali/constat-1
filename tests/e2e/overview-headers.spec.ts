import { expect, test } from "@playwright/test";

async function demo(page: import("@playwright/test").Page, role = "Super Admin") {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: `Explore as ${role}` }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("compact overview headers keep the shared period, guidance and group actions", async ({ page }) => {
  await demo(page);
  await page.goto("/dashboard");
  const dashboardHeader = page.locator(".dashboard-standing-header");
  await expect(dashboardHeader).toContainText("Site standing");
  await expect(dashboardHeader.getByRole("button", { name: /Actions for/ })).toHaveCount(0);
  const dashboardGeometry = await page.evaluate(() => {
    const daily = document.querySelector(".dashboard-daily-report")!.getBoundingClientRect();
    const toolbar = document.querySelector(".dashboard-standing-toolbar")!.getBoundingClientRect();
    const header = document.querySelector(".dashboard-standing-header")!.getBoundingClientRect();
    const results = document.querySelector(".dashboard-standing-results")?.getBoundingClientRect();
    return { inOrder: daily.bottom < header.top && header.bottom <= toolbar.top && (!results || toolbar.bottom <= results.top) };
  });
  expect(dashboardGeometry.inOrder).toBe(true);
  await page.getByRole("button", { name: /^Site standing date range:/ }).click();
  await page.getByRole("menuitem", { name: "30 days" }).click();
  await page.goto("/tracking-groups/Materials");
  const header = page.locator(".overview-header");
  await expect(header).toContainText("Materials");
  await expect(header).not.toContainText("Selected period");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Today");
  const geometry = await page.evaluate(() => {
    const heading = document.querySelector(".overview-header .page-heading")!.getBoundingClientRect();
    const period = document.querySelector(".overview-header-period")!.getBoundingClientRect();
    const header = document.querySelector(".overview-header")!.getBoundingClientRect();
    const card = document.querySelector(".group-stat-card")!.getBoundingClientRect();
    return { headingTop: heading.top, periodTop: period.top, gap: card.top - header.bottom };
  });
  expect(Math.abs(geometry.headingTop - geometry.periodTop)).toBeLessThan(20);
  expect(geometry.gap).toBeGreaterThanOrEqual(19);
  expect(geometry.gap).toBeLessThanOrEqual(25);
  await page.getByRole("button", { name: "About Steel" }).focus();
  await expect(page.getByRole("tooltip")).toContainText("Net movement is received minus consumed");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toBeHidden();
  await page.getByRole("button", { name: "Actions for Materials group" }).click();
  await expect(page.getByRole("menuitem", { name: "Add metric" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Actions for Materials group" })).toBeFocused();
  await page.getByRole("button", { name: "Actions for Materials group" }).press("Enter");
  await page.getByRole("menuitem", { name: "Add metric" }).click();
  await expect(page.getByRole("dialog", { name: /Add (tracking )?metric/ })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Actions for Materials group" }).click();
  await page.getByRole("menuitem", { name: "Manage group" }).click();
  await expect(page).toHaveURL(/\/custom-tracking\?group=Materials$/);
  await expect(page.getByRole("heading", { name: "Materials" })).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: /^Site standing date range: 30 days/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Site standing date range: 30 days/ })).toBeVisible();
});

test("Daily Work and custom groups expose the same small menu at mobile widths", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);
  const dashboardMobile = await page.evaluate(() => {
    const daily = document.querySelector(".dashboard-daily-report")!.getBoundingClientRect();
    const toolbar = document.querySelector(".dashboard-standing-toolbar")!.getBoundingClientRect();
    const header = document.querySelector(".dashboard-standing-header")!.getBoundingClientRect();
    return { inOrder: daily.bottom < header.top && header.bottom <= toolbar.top,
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
    ["/tracking-groups/Machinery", "Machinery", "Add metric"],
    ["/tracking-groups/Attendance", "Workforce", "Add metric"],
    ["/tracking-groups/Materials", "Materials", "Add metric"],
    ["/tracking-groups/Accounts", "Accounts", "Add metric"],
    ["/work-activities", "Work Log", "Add work item"],
    ["/tracking-groups/Site%20Operations", "Site Operations", "Add metric"],
    ["/tracking-groups/mess", "Mess", "Add metric"],
  ];
  for (const [path, title, add] of pages) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: title, exact: true, level: 1 })).toBeVisible();
    await expect(page.locator(".overview-header")).not.toContainText("Selected period");
    await expect(page.getByRole("button", { name: add })).toHaveCount(0);
    await page.getByRole("button", { name: /^Date range:/ }).click();
    await page.getByRole("dialog", { name: "Date range" }).getByRole("radio", { name: "30 days" }).check();
    await page.getByRole("dialog", { name: "Date range" }).getByRole("button", { name: "Apply" }).click();
    const positions = await page.evaluate(() => {
      const trigger = document.querySelector(".overview-header .mobile-reporting-trigger")!.getBoundingClientRect();
      return { width: document.documentElement.scrollWidth, viewport: innerWidth, triggerWidth: trigger.width };
    });
    expect(positions.width).toBeLessThanOrEqual(positions.viewport);
    expect(positions.triggerWidth).toBeGreaterThan(300);
    await page.getByRole("button", { name: `Actions for ${title} group` }).click();
    await expect(page.getByRole("menuitem", { name: add })).toBeVisible();
    if (title === "Work Log") {
      await expect(page.getByRole("menuitem", { name: "Add custom metric" })).toBeVisible();
      await expect(page.getByRole("menuitem", { name: "Manage group" })).toBeVisible();
    }
    await page.getByRole("menuitem", { name: add }).click();
    await expect(page.getByRole("dialog", { name: add })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  }
  await page.getByRole("button", { name: "Actions for Mess group" }).click();
  await page.getByRole("menuitem", { name: "Add metric" }).click();
  const form = page.getByRole("dialog", { name: "Add metric" });
  await form.getByRole("textbox", { name: "Metric name *" }).fill("Meal count");
  await form.getByRole("button", { name: /New field 1/ }).click();
  await form.getByRole("textbox", { name: "Field name *" }).fill("Meals");
  await form.getByRole("button", { name: "Save metric" }).click();
  await expect(page.locator(".group-stat-card")
    .filter({ has: page.getByRole("heading", { name: "Meal count" }) })
    .getByRole("link", { name: "View records for Meal count" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Date range: 30 days/ })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("employees cannot open tracking configuration from overviews", async ({ page }) => {
  await demo(page, "Employee");
  await page.goto("/tracking-groups/Materials");
  await expect(page.getByRole("heading", { name: "Tracking group unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Actions for Materials group" })).toHaveCount(0);
});
