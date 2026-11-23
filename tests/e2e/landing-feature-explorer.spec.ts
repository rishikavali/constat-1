import { expect, test } from "@playwright/test";

const samples = [
  ["Machinery", "Machinery Usage", "Diesel Log", "14 h", "120 km", "₹24,102"],
  ["Workforce", "Employee attendance", "Designation", "Labour", "35 person-days"],
  ["Materials", "Material inventory", "Consumed", "Available", "18.4", "tonnes"],
  ["Accounts", "Daily Expenses", "Plywood for formwork", "₹28,600"],
  ["Work Log", "Work Sheet", "running ft", "Work Diary"],
  ["Site Operations", "Stores", "Days used", "Site issues", "Open", "Resolved"],
] as const;

const whySections = [
  ["Why ConStat", "A new standard for construction tracking.", "Greater accountability."],
  ["Why we built ConStat", "Built by contractors, for contractors.", "Numbers leave a record."],
  ["Why start now", "Because the site you run today is already generating work and costs.", "You don’t need a complete history to begin."],
] as const;

for (const width of [1920, 1440, 390, 320]) {
  test(`landing typography and Why tabs work at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const main = page.getByRole("main");
    const how = main.getByRole("region", { name: "From the site to the dashboard." });
    const about = main.getByRole("region", { name: "About ConStat" });
    const tabs = about.getByRole("tablist", { name: "Why ConStat" });
    const panel = about.getByRole("tabpanel");
    const reference = main.getByRole("heading", { name: "Everything on site. One place." });
    const typography = (selector: import("@playwright/test").Locator) => selector.evaluate(element => {
      const { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing } = getComputedStyle(element);
      return { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing };
    });
    await expect(main.locator(":scope > section")).toHaveCount(4);
    await expect(main.getByRole("heading", { name: "Sample dashboard" })).toHaveCount(0);
    await expect(tabs.getByRole("tab")).toHaveText(whySections.map(([label]) => label));
    await expect(tabs.getByRole("tab", { name: "Why ConStat", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(panel).toHaveCount(1);
    const titleStyle = await typography(reference);
    expect(await typography(how.getByRole("heading", { level: 2 }))).toEqual(titleStyle);
    expect(parseFloat((await typography(main.getByRole("heading", { level: 1 }))).fontSize)).toBeGreaterThan(parseFloat(titleStyle.fontSize));
    const preview = main.getByRole("tabpanel", { name: "Machinery", exact: true });
    const subtitleStyle = await typography(preview.getByRole("heading", { level: 3 }));
    const previewTableStyle = await typography(preview.getByRole("columnheader", { name: "Machine", exact: true }));
    expect(parseFloat(previewTableStyle.fontSize)).toBeLessThan(parseFloat(subtitleStyle.fontSize));
    for (const title of await how.getByRole("heading", { level: 3 }).all()) {
      expect(await typography(title)).toEqual(subtitleStyle);
    }

    const hero = main.locator(".light-hero");
    const getFirstParagraph = (section: import("@playwright/test").Locator) => section.locator("p").first();
    const heroCopy = await typography(getFirstParagraph(hero));
    const heroAction = hero.getByRole("link", { name: "Start tracking your site", exact: true });
    const demoAction = hero.getByRole("link", { name: "Explore demo", exact: true });
    const actionStyle = await typography(heroAction);
    expect(await typography(demoAction)).toEqual(actionStyle);
    await expect(heroAction).toHaveAttribute("href", "/pricing");
    await expect(demoAction).toHaveAttribute("href", "/demo-login");
    await expect(page.locator(".landing-pricing-accent")).toHaveCSS("background-image", /linear-gradient/);
    await expect(page.getByRole("navigation", { name: "Footer navigation" }).getByRole("link", { name: "Register" }))
      .toHaveAttribute("href", "/signup");

    const panelPosition = () => panel.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top + scrollY, height: rect.height };
    });
    const initial = await panelPosition();
    for (const [label, title, text] of whySections) {
      const tab = tabs.getByRole("tab", { name: label, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(panel).toHaveAccessibleName(label);
      await expect(panel.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await expect(panel).toContainText(text);
      expect(await typography(panel.getByRole("heading", { level: 2 }))).toEqual(titleStyle);
      expect(await typography(getFirstParagraph(panel))).toEqual(heroCopy);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const position = await panelPosition();
      expect(position.top).toBeCloseTo(initial.top, 0);
      if (width > 740) expect(position.height).toBeCloseTo(initial.height, 0);
      else if (label === "Why we built ConStat") expect(position.height).toBeLessThan(initial.height);
      if (width === 1440 || width === 390) {
        await about.evaluate(element => element.scrollIntoView({ block: "start" }));
        await about.screenshot({ path: info.outputPath(`${label.toLowerCase().replaceAll(" ", "-")}-${width}.png`) });
      }
    }
    const finalTab = tabs.getByRole("tab", { name: "Why start now", exact: true });
    await finalTab.focus();
    await page.keyboard.press("Home");
    const firstTab = tabs.getByRole("tab", { name: "Why ConStat", exact: true });
    await expect(firstTab).toBeFocused();
    await expect(panel).toHaveAccessibleName("Why start now");
    await page.keyboard.press("Space");
    await expect(panel).toHaveAccessibleName("Why ConStat");
    await page.keyboard.press("ArrowRight");
    await expect(tabs.getByRole("tab", { name: "Why we built ConStat", exact: true })).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe("solid");
    await page.keyboard.press("Enter");
    await expect(panel).toHaveAccessibleName("Why we built ConStat");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(panel).toHaveAccessibleName("Why start now");
    const signup = panel.getByRole("link", { name: "Start with your current site" });
    expect(await typography(signup)).toEqual(actionStyle);
    await expect(signup).toHaveAttribute("href", "/pricing");
    await expect(signup).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await signup.click();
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
    await expect(panel.getByText("Sample data", { exact: true })).toBeVisible();
    const original = await panel.boundingBox();
    expect(original).toBeTruthy();

    for (const [label, ...content] of samples) {
      const tab = tabs.getByRole("tab", { name: label });
      if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(panel).toHaveAccessibleName(label);
      await expect(panel).toHaveAttribute("id", (await tab.getAttribute("aria-controls"))!);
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
