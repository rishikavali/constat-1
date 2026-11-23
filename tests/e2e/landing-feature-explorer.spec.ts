import { expect, test } from "@playwright/test";

const samples = [
  ["Machinery", "Machinery Usage", "Diesel Log", "14 h", "120 km", "₹24,102"],
  ["Workforce", "Employee attendance", "Designation", "Labour", "35 person-days"],
  ["Materials", "Material inventory", "Consumed", "Available", "18.4", "tonnes"],
  ["Accounts", "Daily Expenses", "Plywood for formwork", "₹28,600"],
  ["Work Log", "Work Sheet", "running ft", "Work Diary"],
  ["Site Operations", "Stores", "Days used", "Site issues", "Open", "Resolved"],
] as const;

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
