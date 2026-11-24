import { expect, test, type Locator } from "@playwright/test";

const samples = [
  ["Machinery", "Machinery Usage", "Diesel Log", "14 h", "120 km", "₹24,102"],
  ["Workforce", "Employee attendance", "Designation", "Labour", "35 person-days"],
  ["Materials", "Material inventory", "Consumed", "Available", "18.4", "tonnes"],
  ["Accounts", "Daily Expenses", "Plywood for formwork", "₹28,600"],
  ["Work Log", "Work Sheet", "running ft", "Work Diary"],
  ["Site Operations", "Stores", "Days used", "Site issues", "Open", "Resolved"],
] as const;

const whySections = [
  ["WHY CONSTAT", "A new standard for construction tracking.", "Greater accountability.", "rgb(255, 255, 255)"],
  ["WHY WE BUILT CONSTAT", "Built by contractors, for contractors.", "Numbers leave a record.", "rgb(21, 21, 21)"],
  ["WHY START NOW", "Because the site you run today is already generating work and costs.", "You don’t need a complete history to begin.", "rgb(247, 247, 245)"],
] as const;

async function expectTypography(locator: Locator, size: number, height: number, weight: number) {
  const styles = await locator.evaluateAll(elements => elements.map(element => {
    const { fontSize, lineHeight, fontWeight } = getComputedStyle(element);
    return { fontSize, lineHeight, fontWeight };
  }));
  expect(styles.length, locator.toString()).toBeGreaterThan(0);
  for (const style of styles) {
    expect(parseFloat(style.fontSize), locator.toString()).toBeCloseTo(size, 2);
    expect(parseFloat(style.lineHeight), locator.toString()).toBeCloseTo(height, 2);
    expect(style.fontWeight, locator.toString()).toBe(String(weight));
  }
}

for (const width of [1920, 1512, 1440, 1001, 390, 320]) {
  test(`landing typography and standalone Why sections work at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const main = page.getByRole("main");
    const sections = main.locator(":scope > section");
    const how = main.getByRole("region", { name: "From the site to the dashboard." });
    const why = main.locator(".light-benefits, .contractor-line, .start-now");
    const mobile = width <= 700;
    await expect(sections).toHaveCount(6);
    await expect(sections.locator("h2")).toHaveText([
      "Everything on site. One place.",
      "From the site to the dashboard.",
      ...whySections.map(([, title]) => title),
    ]);
    await expect(main.getByRole("heading", { name: "Sample dashboard" })).toHaveCount(0);
    await expect(main.getByRole("tablist")).toHaveCount(1);
    await expect(why).toHaveCount(3);

    const hero = main.locator(".light-hero");
    const heroTitle = hero.getByRole("heading", { level: 1 });
    await expect(heroTitle).toHaveCSS("font-weight", "570");
    if (mobile) {
      const size = Math.min(43, width * 0.115);
      await expectTypography(heroTitle, size, size * 1.07, 570);
    }
    if (width === 1512) await expectTypography(heroTitle, 68.676, 71.423, 570);

    const howTitle = how.getByRole("heading", { level: 2 });
    const featureTitle = main.getByRole("heading", { name: "Everything on site. One place." });
    const headingStyle = (heading: Locator) => heading.evaluate(element => {
      const { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing } = getComputedStyle(element);
      return { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing };
    });
    expect(await headingStyle(featureTitle)).toEqual(await headingStyle(howTitle));
    if (width === 1512 || mobile) {
      const sectionSize = mobile ? 32 : 46;
      await expectTypography(howTitle, sectionSize, sectionSize * 1.16, 550);
      await expectTypography(how.locator("p"), 14, 23.8, 400);
      await expectTypography(how.getByRole("heading", { level: 3 }), 17, 25.5, 650);
    }
    await expectTypography(main.locator("#features > header p"), 14, 23.8, 400);
    await expectTypography(main.getByText("Make it work your way.", { exact: true }), 14, 23.8, 500);
    const heroAction = hero.getByRole("link", { name: "Start tracking your site", exact: true });
    const demoAction = hero.getByRole("link", { name: "Explore demo", exact: true });
    await expect(heroAction).toHaveAttribute("href", "/pricing");
    await expect(demoAction).toHaveAttribute("href", "/demo-login");
    await expect(page.locator(".landing-pricing-accent")).toHaveCSS("background-image", /linear-gradient/);
    await expect(page.getByRole("navigation", { name: "Footer navigation" }).getByRole("link", { name: "Register" }))
      .toHaveAttribute("href", "/signup");

    for (const [index, [label, title, text, background]] of whySections.entries()) {
      const section = why.nth(index);
      const heading = section.getByRole("heading", { name: title, exact: true });
      await expect(heading).toBeVisible();
      await expect(section.getByText(label, { exact: true })).toBeVisible();
      await expect(section).toContainText(text);
      await expect(section).toHaveCSS("background-color", background);
    }
    await expect(why.first().getByRole("listitem")).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    const signup = why.last().getByRole("link", { name: "Start with your current site" });
    await expect(signup).toHaveAttribute("href", "/pricing");
    await expect(signup).toHaveCSS("background-color", "rgb(17, 17, 17)");
    if (mobile) {
      await page.getByRole("button", { name: "Open menu" }).click();
      await expect(page.getByRole("link", { name: "View pricing" })).toBeVisible();
    }
    const textFits = await page.locator(".landing-page :is(h1, h2, h3, .btn):visible").evaluateAll(elements => (
      elements.every(element => element.scrollWidth <= element.clientWidth + 1)
    ));
    expect(textFits).toBe(true);
    if (mobile) await page.getByRole("button", { name: "Close menu" }).click();
    if (width === 1440 || width === 390) {
      const clip = await why.evaluateAll(sections => {
        const first = sections[0].getBoundingClientRect();
        const last = sections[sections.length - 1].getBoundingClientRect();
        const y = Math.floor(first.top + scrollY);
        return { x: 0, y, width: innerWidth, height: Math.ceil(last.bottom + scrollY) - y };
      });
      await page.screenshot({ fullPage: true, clip, path: info.outputPath(`restored-why-sections-${width}.png`) });
    }
    await signup.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/pricing$/);
  });
}

for (const width of [1440, 390, 320]) {
  test(`public feature explorer works at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const writes: string[] = [];
    page.on("request", request => {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) writes.push(new URL(request.url()).pathname);
    });
    await page.goto("/#features");
    const section = page.getByRole("region", { name: "Everything on site. One place." });
    const tabs = section.getByRole("tablist", { name: "Tracking areas" });
    const horizontal = width < 740;
    await expect(tabs).toHaveAttribute("aria-orientation", horizontal ? "horizontal" : "vertical");
    await expect(tabs.getByRole("tab")).toHaveText(samples.map(([label]) => label));
    const panel = section.getByRole("tabpanel");
    await expect(panel).toHaveAccessibleName("Machinery");
    await expect(panel).toHaveCSS("background-color", "rgb(242, 242, 242)");
    const first = tabs.getByRole("tab", { name: "Machinery" });
    await expect(first).toHaveCSS("background-color", "rgb(0, 0, 0)");
    const sampleLabel = panel.getByText("Sample data", { exact: true });
    await expect(sampleLabel).toBeVisible();
    await expectTypography(sampleLabel, 12, 18, 400);
    await expectTypography(section.locator(".summary-measure strong"), 20, 26, 550);
    await expectTypography(section.locator(".summary-figures dt, .summary-measure > span, .work-unit"), 12, 18, 400);
    const original = await panel.boundingBox();
    expect(original).toBeTruthy();

    for (const [label, ...content] of samples) {
      const tab = tabs.getByRole("tab", { name: label });
      if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(panel).toHaveAccessibleName(label);
      await expect(panel).toHaveAttribute("id", (await tab.getAttribute("aria-controls"))!);
      await expectTypography(tabs.getByRole("tab"), 14, 21, 500);
      await expectTypography(panel.getByRole("heading", { level: 3 }), 20, 26, 550);
      await expectTypography(panel.getByRole("heading", { level: 4 }), 15, 21, 550);
      await expectTypography(panel.locator(":scope > header p"), 14, 23.8, 400);
      await expectTypography(panel.getByRole("columnheader"), 13, 19.5, 500);
      await expectTypography(panel.locator("tbody td:last-child"), 13, 19.5, 400);
      await expectTypography(panel.locator("tbody :nth-child(1 of td:not([data-table-column]))"), 13, 19.5, 500);
      for (const text of content) await expect(panel).toContainText(text);
      await expect(panel.getByRole("link")).toHaveCount(0);
      await expect(panel.getByRole("button")).toHaveCount(0);
      expect((await panel.boundingBox())?.height).toBeCloseTo(original!.height, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }

    await first.focus();
    await page.keyboard.press(horizontal ? "ArrowRight" : "ArrowDown");
    const workforce = tabs.getByRole("tab", { name: "Workforce" });
    await expect(workforce).toBeFocused();
    await expect(panel).toHaveAccessibleName("Site Operations");
    await page.keyboard.press("Space");
    await expect(panel).toHaveAccessibleName("Workforce");
    if (horizontal) {
      const table = panel.getByRole("region", { name: "Employee attendance table" });
      expect(await table.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
    }
    await page.keyboard.press("End");
    const operations = tabs.getByRole("tab", { name: "Site Operations" });
    await expect(operations).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel).toHaveAccessibleName("Site Operations");
    if (horizontal) {
      expect(await operations.evaluate(element => {
        const button = element.getBoundingClientRect();
        const strip = element.parentElement!.getBoundingClientRect();
        return button.left >= strip.left - 1 && button.right <= strip.right + 1;
      })).toBe(true);
    }
    await page.keyboard.press("Home");
    await expect(first).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel).toHaveAccessibleName("Machinery");
    await page.keyboard.press("Tab");
    await expect(panel).toBeFocused();
    await expect(page).toHaveURL(/\/#features$/);
    expect(writes).toEqual([]);
    if (width !== 320) await section.screenshot({ path: info.outputPath(`explorer-${width}.png`) });
  });
}
