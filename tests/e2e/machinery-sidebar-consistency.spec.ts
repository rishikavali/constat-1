import { expect, test, type Page } from "@playwright/test";

async function sidebarStyles(page: Page) {
  return page.evaluate(() => {
    const sidebar = document.querySelector<HTMLElement>("#workspace-sidebar")!;
    const measure = (selector: string) => {
      const element = sidebar.querySelector<HTMLElement>(selector)!;
      const style = getComputedStyle(element);
      return {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        minHeight: style.minHeight,
        height: Math.round(element.getBoundingClientRect().height),
        padding: style.padding,
        marginBottom: style.marginBottom,
      };
    };
    return {
      zoom: window.visualViewport?.scale,
      sidebarPadding: getComputedStyle(sidebar).padding,
      group: measure('.nav-group-page-link[href="/tracking-groups/Machinery"]'),
      child: measure('.nav-link[href="/diesel"]'),
      search: measure('.sidebar-group-search input'),
      groupSpacing: getComputedStyle(sidebar.querySelector(".nav-group")!).marginBottom,
    };
  });
}

test("Machinery pages share the same sidebar typography and spacing", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const results = new Map<string, Awaited<ReturnType<typeof sidebarStyles>>>();
    for (const [route, heading] of [
      ["/machinery", "Machines"],
      ["/diesel", "Diesel Log"],
      ["/daily-machinery-usage", "Machinery Usage"],
    ]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      if (width === 390) await page.getByRole("button", { name: "Open navigation" }).click();
      const expand = page.getByRole("button", { name: "Expand Machinery" });
      if (await expand.count()) await expand.click();
      await expect(page.locator('#workspace-sidebar .nav-link[href="/diesel"]')).toBeVisible();
      results.set(route, await sidebarStyles(page));
    }
    expect(results.get("/machinery")).toEqual(results.get("/diesel"));
    expect(results.get("/daily-machinery-usage")).toEqual(results.get("/diesel"));
    expect(results.get("/diesel")?.zoom).toBe(1);
  }
});
