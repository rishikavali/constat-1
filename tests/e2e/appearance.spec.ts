import { expect, test } from "@playwright/test";
import { demoAccounts } from "../../src/lib/auth-seed";

test("public pages stay Light while an explicit workspace Dark preference persists", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  for (const path of ["/", "/login", "/signup", "/signup/employee", "/forgot-password", "/reset-password", "/demo-login"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-appearance", "light");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.getByRole("button", { name: "Appearance", exact: true })).toHaveCount(0);
    expect(await page.locator("html").evaluate((element) => getComputedStyle(element).colorScheme)).toBe("light");
  }

  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "system"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.locator("html").evaluate((element) => getComputedStyle(element).colorScheme)).toBe("light");
  expect(await page.locator('input[name="password"]').evaluate((element) => getComputedStyle(element).colorScheme)).toBe("light");

  const admin = demoAccounts.find((account) => account.role === "super_admin");
  expect(admin).toBeDefined();
  await page.getByLabel("Email Address").fill(admin!.email);
  await page.locator('input[name="password"]').fill(admin!.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.locator("aside.sidebar").getByRole("button", { name: "Appearance" }).click();
  await expect(page.getByRole("radio", { name: "System" })).toHaveCount(0);
  const light = page.getByRole("radio", { name: "Light" });
  await expect(light).toBeChecked();
  await page.getByRole("radio", { name: "Dark" }).focus();
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login$/);

  for (const path of ["/", "/login", "/signup", "/forgot-password"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.getByRole("button", { name: "Appearance", exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  }

  const publicTab = await page.context().newPage();
  await publicTab.addInitScript(() => {
    const themes: string[] = [];
    Object.assign(window, { __observedThemes: themes });
    const observeRoot = () => {
      const root = document.documentElement;
      if (!root) return false;
      themes.push(root.getAttribute("data-theme") ?? "");
      new MutationObserver(() => themes.push(root.getAttribute("data-theme") ?? ""))
        .observe(root, { attributes: true, attributeFilter: ["data-theme"] });
      return true;
    };
    if (!observeRoot()) {
      const documentObserver = new MutationObserver(() => {
        if (observeRoot()) documentObserver.disconnect();
      });
      documentObserver.observe(document, { childList: true });
    }
  });
  for (const path of ["/", "/login"]) {
    await publicTab.goto(path);
    await expect(publicTab.locator("html")).toHaveAttribute("data-theme", "light");
    const observed = await publicTab.evaluate(() => (window as typeof window & { __observedThemes: string[] }).__observedThemes);
    expect(observed.length).toBeGreaterThan(0);
    expect(observed).not.toContain("dark");
  }
  await publicTab.close();

  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin!.email);
  await page.locator('input[name="password"]').fill(admin!.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.locator("aside.sidebar").getByRole("button", { name: "Settings" }).click();
  await page.locator("aside.sidebar").getByRole("link", { name: "My Sites" }).click();
  await expect(page).toHaveURL(/\/my-sites$/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const desktopSidebar = page.locator("aside.sidebar");
  await expect(desktopSidebar.getByRole("link", { name: "ConStat dashboard" })).toBeVisible();
  await expect(desktopSidebar.locator(".beta")).toHaveText("BETA");
  await expect(desktopSidebar.getByText("Site workspace")).toHaveCount(0);
  await expect(desktopSidebar.getByText("ConStat V1 beta")).toHaveCount(0);
  await expect(desktopSidebar.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(desktopSidebar.getByRole("searchbox", { name: "Search tracking groups and metrics" })).toBeVisible();
  await expect(desktopSidebar.getByRole("button", { name: "Share feedback" })).toBeVisible();
  await expect(desktopSidebar.getByRole("link", { name: "Help" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Current project" })).toBeVisible();
  const brandBox = await desktopSidebar.locator(".brand").boundingBox();
  const dashboardBox = await desktopSidebar.getByRole("link", { name: "Dashboard", exact: true }).boundingBox();
  expect(brandBox && dashboardBox && dashboardBox.y - brandBox.y - brandBox.height).toBeLessThan(45);

  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.getByRole("banner").getByRole("button", { name: "Appearance" }).click();
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  await page.getByRole("radio", { name: "Dark" }).focus();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.locator('input[name="password"]').evaluate((element) => getComputedStyle(element).colorScheme)).toBe("light");
  expect(await page.evaluate(() => localStorage.getItem("constat.appearance.v1"))).toBe("dark");
  await page.getByLabel("Email Address").fill(admin!.email);
  await page.locator('input[name="password"]').fill(admin!.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.locator("aside.sidebar").getByRole("button", { name: "Appearance" }).click();
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  await page.getByRole("radio", { name: "Light" }).focus();
  await page.keyboard.press("Escape");
  await page.locator("aside.sidebar").getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Light" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("header toggles the sidebar in both themes and keeps the mobile drawer accessible", async ({ page }) => {
  const admin = demoAccounts.find((account) => account.role === "super_admin")!;
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const header = page.locator("header.topbar");
  const desktopToggle = header.locator(".sidebar-header-toggle");
  const sidebar = page.locator("aside.sidebar");
  const footer = sidebar.locator(".sidebar-bottom");
  await expect(footer.locator(".sidebar-utility")).toHaveCount(3);
  await expect(footer.locator(".sidebar-collapse-row, .sidebar-collapse")).toHaveCount(0);

  for (const appearance of ["Light", "Dark"] as const) {
    if (appearance === "Dark") {
      await sidebar.getByRole("button", { name: "Appearance" }).click();
      await page.getByRole("radio", { name: "Dark" }).click();
    }
    await expect(page.locator("html")).toHaveAttribute("data-theme", appearance.toLowerCase());
    await expect(desktopToggle).toHaveAttribute("aria-label", "Collapse sidebar");
    await expect(desktopToggle).toHaveAttribute("title", "Collapse sidebar");
    await expect(desktopToggle).toHaveAttribute("aria-expanded", "true");
    const desktopFooterGap = await footer.locator(".sidebar-utilities").evaluate((row) => window.innerHeight - row.getBoundingClientRect().bottom);
    expect(desktopFooterGap).toBeGreaterThanOrEqual(7);
    expect(desktopFooterGap).toBeLessThanOrEqual(9);
    const toggleBox = await desktopToggle.boundingBox();
    const breadcrumbBox = await header.locator(".breadcrumb").boundingBox();
    expect(toggleBox && breadcrumbBox && toggleBox.x + toggleBox.width <= breadcrumbBox.x).toBe(true);
    expect(toggleBox && breadcrumbBox && Math.abs(toggleBox.y + toggleBox.height / 2 - breadcrumbBox.y - breadcrumbBox.height / 2)).toBeLessThan(3);
    await desktopToggle.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(desktopToggle).toBeFocused();
    await expect(desktopToggle).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Enter");
    await expect(desktopToggle).toHaveAttribute("aria-label", "Expand sidebar");
    await expect(desktopToggle).toHaveAttribute("title", "Expand sidebar");
    await expect(desktopToggle).toHaveAttribute("aria-expanded", "false");
    await expect(desktopToggle).toBeFocused();
    await expect(sidebar).toBeHidden();
    await expect(header.getByRole("button", { name: "Appearance" })).toBeVisible();
    await page.keyboard.press("Space");
    await expect(desktopToggle).toHaveAttribute("aria-label", "Collapse sidebar");
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute("aria-current", "page");
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileToggle = header.locator(".mobile-menu");
  await expect(desktopToggle).toBeHidden();
  for (const appearance of ["Dark", "Light"] as const) {
    if (appearance === "Light") {
      await header.getByRole("button", { name: "Appearance" }).click();
      await page.getByRole("radio", { name: "Light" }).click();
    }
    await expect(page.locator("html")).toHaveAttribute("data-theme", appearance.toLowerCase());
    await expect(mobileToggle).toHaveAttribute("aria-label", "Expand sidebar");
    await expect(mobileToggle).toHaveAttribute("title", "Expand sidebar");
    await expect(mobileToggle).toHaveAttribute("aria-expanded", "false");
    await mobileToggle.click();
    await expect(mobileToggle).toHaveAttribute("aria-expanded", "true");
    await expect(sidebar).toBeVisible();
    await expect(footer.locator(".sidebar-utility")).toHaveCount(3);
    const mobileFooterGap = await footer.locator(".sidebar-utilities").evaluate((row) => window.innerHeight - row.getBoundingClientRect().bottom);
    expect(mobileFooterGap).toBeGreaterThanOrEqual(7);
    expect(mobileFooterGap).toBeLessThanOrEqual(9);
    await expect(sidebar.getByRole("button", { name: "Collapse sidebar", exact: true })).toHaveAttribute("title", "Collapse sidebar");
    await sidebar.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await expect(mobileToggle).toHaveAttribute("aria-expanded", "false");
    await expect(mobileToggle).toBeFocused();
  }

  await page.setViewportSize({ width: 390, height: 500 });
  await mobileToggle.click();
  await sidebar.getByRole("button", { name: "Expand Machinery" }).click();
  const footerBeforeScroll = await footer.boundingBox();
  const scrollPosition = await sidebar.locator("nav").evaluate((nav) => {
    nav.scrollTop = nav.scrollHeight;
    return nav.scrollTop;
  });
  expect(scrollPosition).toBeGreaterThan(0);
  const footerAfterScroll = await footer.boundingBox();
  expect(footerAfterScroll?.y).toBeCloseTo(footerBeforeScroll!.y, 0);
});

test("sidebar boundary and header toggle travel together through rapid reversals", async ({ page }) => {
  const admin = demoAccounts.find((account) => account.role === "super_admin")!;
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.waitForLoadState("networkidle");

  const dataRequests: string[] = [];
  page.on("request", (request) => {
    if (["fetch", "xhr", "document"].includes(request.resourceType())) dataRequests.push(request.url());
  });

  for (const appearance of ["Light", "Dark"] as const) {
    if (appearance === "Dark") {
      await page.locator("aside.sidebar").getByRole("button", { name: "Appearance" }).click();
      await page.getByRole("radio", { name: "Dark" }).click();
    }
    const trace = await page.evaluate(async () => {
      const button = document.querySelector<HTMLButtonElement>(".sidebar-header-toggle")!;
      const sidebar = document.querySelector<HTMLElement>("#workspace-sidebar")!;
      const main = document.querySelector<HTMLElement>(".main-shell")!;
      const sample = () => ({
        buttonLeft: button.getBoundingClientRect().left,
        sidebarRight: sidebar.getBoundingClientRect().right,
        mainLeft: main.getBoundingClientRect().left,
        buttonVisible: getComputedStyle(button).display !== "none" && button.isConnected,
      });
      const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
      const expanded = sample();
      button.click();
      await wait(80);
      const collapsing = sample();
      button.click();
      await wait(80);
      const expanding = sample();
      button.click();
      await wait(270);
      const collapsed = sample();
      return { expanded, collapsing, expanding, collapsed, sameButton: button === document.querySelector(".sidebar-header-toggle") };
    });
    expect(trace.sameButton).toBe(true);
    for (const frame of [trace.expanded, trace.collapsing, trace.expanding, trace.collapsed]) {
      expect(frame.buttonVisible).toBe(true);
      expect(frame.buttonLeft - frame.sidebarRight).toBeGreaterThanOrEqual(8);
      expect(frame.buttonLeft - frame.sidebarRight).toBeLessThanOrEqual(12);
      expect(Math.abs(frame.mainLeft - frame.sidebarRight)).toBeLessThan(2);
    }
    expect(trace.collapsing.buttonLeft).toBeLessThan(trace.expanded.buttonLeft);
    expect(trace.collapsing.buttonLeft).toBeGreaterThan(trace.collapsed.buttonLeft);
    expect(trace.expanding.buttonLeft).toBeGreaterThan(trace.collapsing.buttonLeft);
    expect(trace.collapsed.buttonLeft).toBeGreaterThanOrEqual(8);
    expect(trace.collapsed.buttonLeft).toBeLessThanOrEqual(12);
    await expect(page.locator(".sidebar-header-toggle")).toHaveAttribute("aria-label", "Expand sidebar");
    await expect(page.locator("#workspace-sidebar")).toBeHidden();
    await page.locator(".sidebar-header-toggle").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".sidebar-header-toggle")).toBeFocused();
    await expect(page.locator("#workspace-sidebar")).toBeVisible();
  }
  expect(dataRequests).toEqual([]);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".main-shell")).toHaveCSS("transition-duration", "0s");
  await page.locator(".sidebar-header-toggle").click();
  await expect(page.locator(".sidebar-header-toggle")).toHaveAttribute("aria-label", "Expand sidebar");
  await expect(page.locator("#workspace-sidebar")).toBeHidden();
});

test("Dashboard and My Sites fit mobile in both explicit appearances", async ({ page }) => {
  const admin = demoAccounts.find((account) => account.role === "super_admin")!;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  for (const appearance of ["Light", "Dark"] as const) {
    await page.getByRole("banner").getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("radio", { name: appearance }).click();
    for (const path of ["/dashboard", "/my-sites"]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", appearance.toLowerCase());
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      if (path === "/dashboard" && appearance === "Dark") {
        await expect(page.locator(".stat").first()).toHaveCSS("background-color", "rgb(0, 0, 0)");
        await expect(page.locator(".panel").first()).toHaveCSS("background-color", "rgb(0, 0, 0)");
      }
    }
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
    const sidebar = page.locator("aside.sidebar");
    await expect(sidebar.getByRole("link", { name: "ConStat dashboard" })).toBeVisible();
    await expect(sidebar.locator(".beta")).toHaveText("BETA");
    await expect(sidebar.getByText("Site workspace")).toHaveCount(0);
    await expect(sidebar.getByText("ConStat V1 beta")).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
    await expect(sidebar.getByRole("searchbox", { name: "Search tracking groups and metrics" })).toBeVisible();
    await expect(sidebar.getByRole("button", { name: "Appearance" })).toBeVisible();
    await expect(sidebar.getByRole("button", { name: "Share feedback" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Help" })).toBeVisible();
    await expect(sidebar.locator(".sidebar-collapse-row, .sidebar-collapse")).toHaveCount(0);
    const selectedSite = sidebar.getByRole("link", { name: "My Sites", exact: true });
    await expect(selectedSite).toHaveAttribute("aria-current", "page");
    await expect(selectedSite).toHaveCSS("background-color", appearance === "Light" ? "rgb(0, 0, 0)" : "rgb(42, 43, 46)");
    await expect(page.getByRole("combobox", { name: "Current project" })).toBeVisible();
    await sidebar.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  }
});

test("sidebar selection follows destination, not group expansion, including browser history", async ({ page }) => {
  const admin = demoAccounts.find((account) => account.role === "super_admin")!;
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const sidebar = page.locator("aside.sidebar");
  const dashboard = sidebar.getByRole("link", { name: "Dashboard", exact: true });
  const group = sidebar.locator('a.nav-group-page-link[href="/tracking-groups/Machinery"]');
  const chevron = sidebar.getByRole("button", { name: "Expand Machinery" });
  const metric = sidebar.getByRole("link", { name: "Diesel Log", exact: true });
  await expect(dashboard).toHaveAttribute("aria-current", "page");
  await expect(dashboard).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(dashboard).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(group).not.toHaveAttribute("aria-current", "page");
  await chevron.click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(group).not.toHaveAttribute("aria-current", "page");
  await expect(dashboard).toHaveAttribute("aria-current", "page");

  await group.click();
  await expect(page).toHaveURL(/\/tracking-groups\/Machinery$/);
  await expect(group).toHaveAttribute("aria-current", "page");
  await page.mouse.move(1200, 150);
  await expect(group).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(dashboard).not.toHaveAttribute("aria-current", "page");
  await metric.click();
  await expect(page).toHaveURL(/\/diesel$/);
  await expect(metric).toHaveAttribute("aria-current", "page");
  await expect(group).not.toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(group).toHaveAttribute("aria-current", "page");
  await page.goForward();
  await expect(metric).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(metric).toHaveAttribute("aria-current", "page");

  await sidebar.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(metric).toHaveCSS("background-color", "rgb(42, 43, 46)");
  await expect(metric).toHaveCSS("color", "rgb(246, 247, 248)");
});

test("one sidebar group expands at a time and Manage Metrics cards read as distinct surfaces", async ({ page }) => {
  const admin = demoAccounts.find((account) => account.role === "super_admin")!;
  await page.goto("/demo-login");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.locator("aside.sidebar").getByRole("button", { name: "Settings" }).click();
  await page.locator("aside.sidebar").getByRole("link", { name: "Manage Metrics" }).click();
  await expect(page).toHaveURL(/\/custom-tracking$/);
  await page.getByRole("button", { name: "Add tracking group" }).click();
  await page.getByLabel("Group name").fill("Sidebar Preview Group");
  await page.getByRole("button", { name: "Create group" }).click();
  const cards = page.locator(".tracking-section .tracking-workspace-group");
  await expect(page.getByRole("region", { name: "Sidebar Preview Group tracking items" })).toBeVisible();
  await expect(cards.first()).toHaveCSS("background-color", "rgb(245, 245, 246)");
  await expect(cards.first()).toHaveCSS("border-color", "rgb(228, 228, 231)");
  await expect(cards.first().locator(".tracking-remove").first()).toHaveCSS("background-color", "rgb(255, 255, 255)");

  const sidebar = page.locator("aside.sidebar");
  const expanded = sidebar.locator(".nav-group-collapsible .nav-group-toggle[aria-expanded='true']");
  const toggle = (label: string) => sidebar.getByRole("button", {
    name: label === "Settings" ? "Settings" : new RegExp(`^(Expand|Collapse) ${label}$`),
  });
  await expect(expanded).toHaveCount(1);
  await toggle("Machinery").click();
  await expect(toggle("Machinery")).toHaveAttribute("aria-expanded", "true");
  await expect(toggle("Settings")).toHaveAttribute("aria-expanded", "false");
  await expect(expanded).toHaveCount(1);
  await toggle("Settings").click();
  await expect(toggle("Machinery")).toHaveAttribute("aria-expanded", "false");
  await expect(expanded).toHaveCount(1);
  await toggle("Materials").click();
  await expect(toggle("Settings")).toHaveAttribute("aria-expanded", "false");
  await expect(expanded).toHaveCount(1);
  await toggle("Sidebar Preview Group").click();
  await expect(toggle("Materials")).toHaveAttribute("aria-expanded", "false");
  await expect(expanded).toHaveCount(1);
  await toggle("Sidebar Preview Group").click();
  await expect(expanded).toHaveCount(0);
  await expect(sidebar.locator('a.nav-link[href="/custom-tracking"]')).toHaveAttribute("aria-current", "page");

  const search = sidebar.getByRole("searchbox", { name: "Search tracking groups and metrics" });
  await search.fill("Diesel");
  await expect(expanded).toHaveCount(1);
  await expect(toggle("Machinery")).toHaveAttribute("aria-expanded", "true");
  await sidebar.getByRole("button", { name: "Clear tracking search" }).click();
  await expect(expanded).toHaveCount(1);
  await page.reload();
  await expect(expanded).toHaveCount(1);

  await sidebar.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(cards.first()).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(cards.first()).toHaveCSS("border-color", "rgba(0, 0, 0, 0)");
  await expect(cards.first().locator(".tracking-remove").first()).toHaveCSS("background-color", "rgb(21, 22, 24)");

  await page.setViewportSize({ width: 390, height: 844 });
  for (const appearance of ["Dark", "Light"] as const) {
    if (appearance === "Light") {
      await page.getByRole("banner").getByRole("button", { name: "Appearance" }).click();
      await page.getByRole("radio", { name: "Light" }).click();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(cards.first()).toHaveCSS("background-color", appearance === "Dark" ? "rgb(0, 0, 0)" : "rgb(245, 245, 246)");
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
    await expect(expanded).toHaveCount(1);
    await toggle("Settings").click();
    await toggle("Machinery").focus();
    await page.keyboard.press("Enter");
    await expect(toggle("Machinery")).toHaveAttribute("aria-expanded", "true");
    await expect(expanded).toHaveCount(1);
    await sidebar.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  }
});
