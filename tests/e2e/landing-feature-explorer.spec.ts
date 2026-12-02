import { expect, test, type Locator } from "@playwright/test";

const samples = [
  ["Machinery", "Machinery Usage", "Diesel Log", "14 h", "120 km", "₹24,102"],
  ["Workforce", "Employee attendance", "Designation", "Labour", "35 person-days", "7 people"],
  ["Materials", "Material inventory", "Consumed", "Available", "18.4", "tonnes"],
  ["Accounts", "Daily Expenses", "Plywood for formwork", "₹28,600"],
  ["Work Log", "Work Sheet", "running ft", "Work Diary"],
  ["Site Operations", "Stores", "Days used", "Site issues", "Open", "Resolved"],
] as const;

const whyExamples = [
  ["Why ConStat", "A new standard for construction tracking.", [
    "ConStat gives every site a structured digital record—whether tracking begins here or moves from registers and scattered sheets.",
    "It brings work, resources, costs and issues into one place, then turns daily entries into useful statistics and insights that are difficult to uncover on paper.",
  ]],
  ["Why we built ConStat", "Built by contractors, for\ncontractors.", [
    "From our own experience as contractors, we learned that trust matters—but site operations still need verification.",
    "ConStat turns daily records into accountability, helping prevent waste, misuse and unnecessary costs.",
    "People can miss details. Numbers leave a record.",
  ]],
  ["Why start now", "Start with the site you’re\nrunning today.", [
    "You don’t need a complete history to begin. Record what happens today and build a clearer picture from here.",
  ]],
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

for (const width of [1920, 1512, 1440, 1280, 1001, 390, 320]) {
  test(`landing typography and the Why tabs work at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const main = page.getByRole("main");
    const sections = main.locator(":scope > section");
    const how = main.getByRole("region", { name: "From the site to the dashboard." });
    const why = main.getByRole("region", { name: "About ConStat" });
    const whyTabs = why.getByRole("tablist", { name: "Why ConStat" });
    const whyPanel = why.getByRole("tabpanel");
    const whyCard = whyPanel.locator("..");
    const mobile = width <= 700;
    await expect(sections).toHaveCount(4);
    await expect(main.getByRole("heading", { level: 2 })).toHaveText([
      "Everything on site. One place.",
      "From the site to the dashboard.",
      whyExamples[0][1],
    ]);
    await expect(main.getByRole("heading", { name: "Sample dashboard" })).toHaveCount(0);
    await expect(main.getByRole("tablist")).toHaveCount(2);
    await expect(whyTabs).toHaveAttribute("aria-orientation", "horizontal");
    await expect(whyPanel).toHaveAccessibleName("Why ConStat");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator(".landing-page")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(whyCard).toHaveCSS("background-color", "rgb(21, 21, 21)");
    await expect(whyCard).toHaveCSS("border-radius", "10px");
    await expect(whyTabs).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(whyTabs.locator("..")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    expect(await whyCard.evaluate(card => card.previousElementSibling?.getAttribute("role"))).toBe("tablist");
    await expect(why.locator(".eyebrow")).toHaveCount(0);
    const footer = page.locator("main + footer");
    await expect(footer).toBeVisible();
    for (const link of await footer.locator("nav a").all()) {
      await expect(link).toHaveCSS("font-size", "12px");
      await expect(link).toHaveCSS("color", "rgb(17, 18, 20)");
    }
    for (const [selector, size] of [[".landing-footer-brand p", "11px"], [".landing-footer-bottom small", "10px"]]) {
      await expect(footer.locator(selector)).toHaveCSS("font-size", size);
      await expect(footer.locator(selector)).toHaveCSS("color", "rgb(119, 119, 119)");
    }

    const hero = main.locator(".light-hero");
    const heroTitle = hero.getByRole("heading", { level: 1 });
    await expect(heroTitle).toHaveAccessibleName("Monitor your sites, from here.");
    await expect(heroTitle).toHaveCSS("font-weight", "570");
    await expect(heroTitle.getByText("from here.", { exact: true })).toHaveCSS("color", "rgb(133, 133, 129)");
    const heroDescription = hero.locator(".light-hero-description");
    await expect(heroDescription).toHaveJSProperty("innerText", "Your team records the day.\nManagement sees the complete picture.");
    await expect(heroDescription).toHaveCSS("color", "rgb(95, 98, 105)");
    await expectTypography(heroDescription, 16, 27.2, 400);
    await expect(hero.getByText("Track resources. Verify work. Control costs.", { exact: true })).toBeVisible();
    if (mobile) {
      const size = Math.min(43, width * 0.115);
      await expectTypography(heroTitle, size, size * 1.07, 570);
    } else {
      await page.evaluate(() => document.fonts.ready);
      const lines = await heroTitle.evaluate(heading => {
        const primaryLine = document.createRange();
        primaryLine.selectNodeContents(heading.firstChild!);
        return [...primaryLine.getClientRects()].filter(rect => rect.width > 0).length;
      });
      expect(lines).toBe(1);
      const descriptionLines = await heroDescription.evaluate(element => (
        element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)
      ));
      expect(descriptionLines).toBeCloseTo(2, 2);
    }
    if (width === 1512) await expectTypography(heroTitle, 68.676, 71.423, 570);

    const howTitle = how.getByRole("heading", { level: 2 });
    const featureTitle = main.getByRole("heading", { name: "Everything on site. One place." });
    await expect(how.locator("ol")).toHaveCSS("grid-template-columns", mobile ? /^\S+$/ : /^\S+ \S+ \S+$/);
    await expect(how.locator("li > span")).toHaveText(["01", "02", "03"]);
    await expect(how.getByRole("heading", { level: 3 })).toHaveText(["Create your site", "Record the day", "Review and act"]);
    await expect(how.locator("li p")).toHaveText([
      "Choose what you want to track.",
      "Your team enters daily activity.",
      "See work, resource usage and expenses.",
    ]);
    const desktopSectionSize = width > 1512
      ? Math.min(78, width * 0.0305)
      : Math.min(46, Math.max(29, width * 0.033));
    const sectionTitleSize = mobile ? 32 : desktopSectionSize;
    for (const title of [featureTitle, howTitle]) {
      await expectTypography(title, sectionTitleSize, sectionTitleSize * 1.16, 550);
      await expect(title).toHaveCSS("color", "rgb(17, 18, 20)");
      await expect(title).toHaveCSS("font-family", /-apple-system/);
      await expect(title).toHaveCSS("font-synthesis", "none");
      if (width === 1512 || mobile) {
        await expect(title).toHaveCSS("letter-spacing", mobile ? "-1px" : "-1.5px");
      }
    }
    if (mobile) {
      for (const title of [featureTitle, howTitle]) {
        const endingLines = await title.evaluate(heading => {
          const text = heading.firstChild as Text;
          const finalWords = /\S+\s+\S+\s*$/.exec(text.data)!;
          const range = document.createRange();
          range.setStart(text, finalWords.index);
          range.setEnd(text, text.length);
          return [...range.getClientRects()].filter(rect => rect.width > 0).length;
        });
        expect(endingLines).toBe(1);
      }
    }
    if (width === 1512 || mobile) {
      await expectTypography(how.locator("p"), 14, 23.8, 400);
      await expectTypography(how.getByRole("heading", { level: 3 }), 17, 25.5, 650);
    }
    await expect(main.getByText("Explore what your team can record—and what you can review.", { exact: true })).toHaveCount(0);
    await expectTypography(main.getByText("Make it work your way.", { exact: true }), 14, 23.8, 500);
    const heroAction = hero.getByRole("link", { name: "Start tracking your site", exact: true });
    const demoAction = hero.getByRole("link", { name: "Explore demo", exact: true });
    await expect(heroAction).toHaveAttribute("href", "/pricing");
    await expect(demoAction).toHaveAttribute("href", "/demo-login");
    await expect(page.locator(".landing-pricing-accent")).toHaveCSS("background-image", /linear-gradient/);
    await expect(page.getByRole("navigation", { name: "Footer navigation" }).getByRole("link", { name: "Register" }))
      .toHaveAttribute("href", "/signup");

    const whyButtons = whyTabs.getByRole("tab");
    await expect(whyButtons).toHaveText(whyExamples.map(([label]) => label));
    await expectTypography(whyButtons, 14, 21, 500);
    const whyButtonBounds = await whyButtons.evaluateAll(buttons => buttons.map(button => {
      const { width, height, top } = button.getBoundingClientRect();
      return { width, height, top };
    }));
    for (const button of whyButtonBounds) {
      expect(button.width).toBeCloseTo(whyButtonBounds[0].width, 1);
      expect(button.top).toBe(whyButtonBounds[0].top);
      expect(button.height).toBe(46);
    }
    expect(await whyTabs.evaluate(strip => strip.scrollWidth > strip.clientWidth)).toBe(mobile);
    if (width === 1440) {
      const inactiveTab = whyButtons.nth(1);
      await inactiveTab.hover();
      await expect(inactiveTab).toHaveCSS("color", "rgb(57, 59, 64)");
      await expect(inactiveTab).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await whyButtons.first().hover();
      await expect(whyButtons.first()).toHaveCSS("color", "rgb(0, 0, 0)");
      await page.mouse.move(0, 0);
    }
    await expect(whyPanel.getByRole("listitem")).toHaveText([
      "Know what happened on site today",
      "Track site costs and resource usage",
      "See each project separately",
      "Verify progress and identify waste",
    ]);
    await expect(whyPanel.getByRole("listitem").first()).toHaveCSS("color", "rgb(208, 208, 208)");

    const panelHeights: number[] = [];
    for (const [index, [label, title, copy]] of whyExamples.entries()) {
      const tab = whyTabs.getByRole("tab", { name: label, exact: true });
      if (index > 0) {
        await tab.click();
        await page.mouse.move(0, 0);
      }
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(tab).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(tab).toHaveCSS("color", "rgb(21, 21, 21)");
      const tabLabel = tab.locator("span");
      await expect(tabLabel).toHaveCSS("text-decoration-line", "underline");
      await expect(tabLabel).toHaveCSS("text-decoration-thickness", "2px");
      const inactive = whyTabs.locator('[role="tab"][aria-selected="false"]').first();
      await expect(inactive).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(inactive).toHaveCSS("color", "rgb(95, 98, 105)");
      await expect(inactive.locator("span")).toHaveCSS("text-decoration-line", "none");
      await expect(whyPanel).toHaveCount(1);
      await expect(whyPanel).toHaveAccessibleName(label);
      await expect(whyPanel).toHaveAttribute("id", (await tab.getAttribute("aria-controls"))!);
      const heading = whyPanel.getByRole("heading", { name: title.replace("\n", " "), exact: true });
      await expect(heading).toHaveCSS("color", "rgb(255, 255, 255)");
      await expectTypography(heading, mobile ? 26 : 40, mobile ? 32.5 : 47, 550);
      await expect(heading).toHaveJSProperty("innerText", title);
      if (!mobile && title.includes("\n")) {
        const lines = await heading.evaluate(element => (
          element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)
        ));
        expect(lines).toBeCloseTo(2, 2);
      }
      const paragraphs = whyPanel.locator("p");
      await expect(paragraphs).toHaveText([...copy]);
      for (const [paragraphIndex, paragraph] of (await paragraphs.all()).entries()) {
        const isClosingStatement = index === 1 && paragraphIndex === copy.length - 1;
        await expectTypography(paragraph, index === 2 ? 15 : 14, index === 2 ? 26 : 24, isClosingStatement ? 500 : 400);
        await expect(paragraph).toHaveCSS("color", isClosingStatement ? "rgb(255, 255, 255)" : "rgb(208, 208, 208)");
      }
      await expect(whyPanel).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const cardBounds = (await whyCard.boundingBox())!;
      const tabBounds = (await whyTabs.boundingBox())!;
      expect(cardBounds.x).toBe(tabBounds.x);
      expect(cardBounds.width).toBe(tabBounds.width);
      expect(cardBounds.y - tabBounds.y - tabBounds.height).toBeCloseTo(14, 1);
      const headingBounds = (await heading.boundingBox())!;
      const spaceAboveHeading = headingBounds.y - cardBounds.y;
      if (width > 740 && index > 0) {
        const spaceBelowHeading = cardBounds.height - spaceAboveHeading - headingBounds.height;
        expect(spaceAboveHeading).toBeCloseTo(spaceBelowHeading, 1);
        if (index === 2) {
          const copyBounds = (await paragraphs.first().locator("..").boundingBox())!;
          const spaceAboveCopy = copyBounds.y - cardBounds.y;
          const spaceBelowCopy = cardBounds.height - spaceAboveCopy - copyBounds.height;
          expect(spaceAboveCopy).toBeCloseTo(spaceBelowCopy, 1);
        }
      } else {
        expect(spaceAboveHeading).toBeGreaterThanOrEqual(20);
        expect(spaceAboveHeading).toBeLessThanOrEqual(28);
      }
      panelHeights.push(cardBounds.height);
      await expect(whyPanel.getByRole("link")).toHaveCount(index === 2 ? 1 : 0);
    }
    if (mobile) {
      expect(panelHeights[1]).toBeLessThan(panelHeights[0]);
    } else {
      expect(panelHeights).toEqual(Array(3).fill(panelHeights[0]));
    }

    await whyButtons.last().focus();
    await page.keyboard.press("ArrowRight");
    await expect(whyButtons.first()).toBeFocused();
    await expect(whyButtons.first()).toHaveCSS("outline-style", "solid");
    await expect(whyButtons.first()).toHaveCSS("outline-color", "rgb(82, 87, 96)");
    await expect(whyPanel).toHaveAccessibleName("Why start now");
    await page.keyboard.press("Enter");
    await expect(whyPanel).toHaveAccessibleName("Why ConStat");
    await expect(whyButtons.first()).toHaveCSS("outline-color", "rgb(82, 87, 96)");
    await expect(why.getByRole("link")).toHaveCount(0);
    await page.keyboard.press("End");
    await expect(whyButtons.last()).toBeFocused();
    await page.keyboard.press("Space");
    await expect(whyPanel).toHaveAccessibleName("Why start now");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    const signup = whyPanel.getByRole("link", { name: "Start tracking your site" });
    await expect(signup).toHaveAttribute("href", "/pricing");
    await expect(signup).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(signup).toHaveCSS("color", "rgb(0, 0, 0)");
    await expect(whyPanel.getByText("Early access · ₹2,999 per site/month", { exact: true })).toHaveCSS("color", "rgb(208, 208, 208)");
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
      await page.screenshot({ fullPage: true, path: info.outputPath(`refined-landing-${width}.png`) });
    }
    await signup.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/pricing$/);
    if (width === 1440 || width === 390) {
      await page.goBack();
      await heroAction.click();
      await expect(page).toHaveURL(/\/pricing$/);
      await page.goBack();
      await demoAction.click();
      await expect(page).toHaveURL(/\/demo-login$/);
    }
  });
}

test("the Why card retains its palette with dark theme tokens", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/");
  const why = page.getByRole("region", { name: "About ConStat" });
  const tabs = why.getByRole("tablist");
  const signupTab = tabs.getByRole("tab", { name: "Why start now" });
  await signupTab.click();
  await page.mouse.move(0, 0);
  const panel = why.getByRole("tabpanel", { name: "Why start now" });
  await expect(panel).toBeVisible();
  // Public routes use light. Apply the dark tokens in this test to verify card isolation.
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await expect(panel.locator("..")).toHaveCSS("background-color", "rgb(21, 21, 21)");
  await expect(signupTab).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(signupTab).toHaveCSS("background-image", "none");
  await expect(signupTab).toHaveCSS("box-shadow", "none");
  await expect(signupTab).toHaveCSS("color", "rgb(21, 21, 21)");
  await expect(panel.getByRole("heading")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(panel.getByRole("link", { name: "Start tracking your site" })).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

for (const width of [1440, 1280, 1001, 1000, 741, 740, 390, 320]) {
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
    const buttons = tabs.getByRole("tab");
    const scrollable = width <= 1000;
    await expect(tabs).toHaveAttribute("aria-orientation", "horizontal");
    await expect(buttons).toHaveText(samples.map(([label]) => label));
    const panel = section.getByRole("tabpanel");
    await expect(panel).toHaveAccessibleName("Machinery");
    await expect(panel).toHaveCSS("background-color", "rgb(242, 242, 242)");
    const first = tabs.getByRole("tab", { name: "Machinery" });
    const sampleLabel = panel.getByText("Sample data", { exact: true });
    await expect(sampleLabel).toBeVisible();
    await expectTypography(sampleLabel, 12, 18, 400);
    await expectTypography(section.locator(".summary-measure strong"), 22, 26.4, 500);
    await expectTypography(section.locator(".summary-figures dt, .summary-measure > span, .work-unit"), 13, 18.2, 400);
    await expectTypography(buttons, 14, 21, 500);
    await expect(buttons.locator("svg")).toHaveCount(6);
    await expect(first.locator("svg")).toHaveCSS("width", "18px");

    const heading = await section.locator(":scope > header h2").boundingBox();
    const tablist = await tabs.boundingBox();
    expect(tablist!.y - heading!.y - heading!.height).toBeCloseTo(24, 0);
    expect(tablist!.x).toBeCloseTo(heading!.x, 1);
    expect(tablist!.width).toBeCloseTo(heading!.width, 1);
    expect(await tabs.evaluate(strip => strip.scrollWidth > strip.clientWidth)).toBe(scrollable);
    const tabWidths = await buttons.evaluateAll(items => items.map(button => {
      const { left, right, top, width, height } = button.getBoundingClientRect();
      const icon = button.querySelector("svg")!.getBoundingClientRect();
      const label = button.querySelector("span")!.getBoundingClientRect();
      return { left, right, top, width, height, groupLeft: icon.left, groupRight: label.right };
    }));
    for (const tab of tabWidths) {
      expect(tab.width).toBeCloseTo(tabWidths[0].width, 1);
      expect(tab.top).toBe(tabWidths[0].top);
      expect(tab.height).toBe(46);
      expect(tab.groupLeft).toBeGreaterThanOrEqual(tab.left);
      expect(tab.groupRight).toBeLessThanOrEqual(tab.right);
      expect((tab.groupLeft + tab.groupRight) / 2).toBeCloseTo((tab.left + tab.right) / 2, 1);
    }
    if (!scrollable) {
      expect(tabWidths[0].left).toBeCloseTo(tablist!.x, 1);
      expect(tabWidths.at(-1)!.right).toBeCloseTo(tablist!.x + tablist!.width, 1);
    }
    const note = section.locator(":scope > div").last();
    await expect(note).toContainText("Make it work your way.");
    await expect(note).toHaveCSS("border-top-width", "0px");
    expect(await section.evaluate(explorer => [
      getComputedStyle(explorer.firstElementChild!, "::before").height,
      getComputedStyle(explorer.lastElementChild!, "::after").height,
    ])).toEqual(["1px", "1px"]);
    const { dividerGaps, eyebrowGaps } = await section.evaluate(explorer => {
      const featureHeading = explorer.firstElementChild!;
      const howSection = explorer.nextElementSibling!;
      const customization = explorer.lastElementChild!;
      const featureEyebrow = featureHeading.querySelector(".eyebrow")!.getBoundingClientRect();
      const howEyebrow = howSection.querySelector(".eyebrow")!.getBoundingClientRect();
      const firstDivider = getComputedStyle(featureHeading, "::before");
      const secondDivider = getComputedStyle(customization, "::after");
      const firstDividerBottom = featureHeading.getBoundingClientRect().top + parseFloat(firstDivider.top) + parseFloat(firstDivider.height);
      const secondDividerBottom = customization.getBoundingClientRect().bottom - parseFloat(secondDivider.bottom);
      return {
        dividerGaps: [featureEyebrow.top - firstDividerBottom, howEyebrow.top - secondDividerBottom],
        eyebrowGaps: [
          featureHeading.querySelector("h2")!.getBoundingClientRect().top - featureEyebrow.bottom,
          howSection.querySelector("h2")!.getBoundingClientRect().top - howEyebrow.bottom,
        ],
      };
    });
    for (const gap of dividerGaps) expect(gap).toBeCloseTo(width <= 740 ? 32 : 52, 0);
    for (const gap of eyebrowGaps) expect(gap).toBeCloseTo(10, 1);

    for (const [label, ...content] of samples) {
      const tab = tabs.getByRole("tab", { name: label });
      if (await tab.getAttribute("aria-selected") !== "true") {
        await tab.click();
        await page.mouse.move(0, 0);
      }
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(tab).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(tab).toHaveCSS("color", "rgb(21, 21, 21)");
      await expect(tab.locator("svg")).toHaveCSS("color", "rgb(21, 21, 21)");
      await expect(tab.locator("span")).toHaveCSS("text-decoration-line", "underline");
      await expect(tab.locator("span")).toHaveCSS("text-decoration-thickness", "2px");
      const inactive = tabs.locator('[role="tab"][aria-selected="false"]').first();
      await expect(inactive).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(inactive.locator("svg")).toHaveCSS("color", "rgb(95, 98, 105)");
      await expect(inactive.locator("span")).toHaveCSS("text-decoration-line", "none");
      await expect(panel).toHaveAccessibleName(label);
      await expect(panel).toHaveAttribute("id", (await tab.getAttribute("aria-controls"))!);
      const preview = await panel.boundingBox();
      const currentTablist = await tabs.boundingBox();
      expect(preview!.x).toBeCloseTo(tablist!.x, 1);
      expect(preview!.width).toBeCloseTo(tablist!.width, 1);
      expect(preview!.y - currentTablist!.y - currentTablist!.height).toBeCloseTo(12, 1);
      await expect(sampleLabel).toBeVisible();
      const period = panel.getByText("Sample period · 5 days", { exact: true });
      await expect(period).toBeVisible();
      await expect(period).toHaveCSS("color", "rgb(95, 98, 105)");
      await expectTypography(period, 12, 18, 400);
      const dates = await panel.locator("time").evaluateAll(times => times.map(time => time.getAttribute("datetime")));
      expect(dates.every(date => date && date >= "2026-11-15" && date <= "2026-11-19")).toBe(true);
      await expectTypography(panel.getByRole("heading", { level: 3 }), 17, 22.1, 600);
      await expectTypography(panel.getByRole("heading", { level: 4 }), 15, 21, 600);
      await expectTypography(panel.locator(":scope > header p"), 14, 23.8, 400);
      await expectTypography(panel.getByRole("columnheader"), 13, 20, 500);
      await expectTypography(panel.locator("tbody td:last-child"), 13, 20, 400);
      await expectTypography(panel.locator("tbody :nth-child(1 of td:not([data-table-column]))"), 13, 20, 500);
      for (const text of content) await expect(panel).toContainText(text);
      if (label === "Work Log") {
        const table = panel.getByRole("region", { name: "Work Sheet table" });
        await expect(table.getByRole("columnheader")).toHaveText([
          "Sl. No.", "Work item", "Quantity executed", "Unit", "Rate (₹/unit)", "Value (₹)",
        ]);
        const expectedRows = [
          ["1", "Excavation", "56", "m³", "₹250", "₹14,000"],
          ["2", "Reinforcement", "3.5", "tonnes", "₹82,000", "₹2,87,000"],
          ["3", "Temporary fencing", "120", "running ft", "₹150", "₹18,000"],
        ];
        const rows = table.locator("tbody tr");
        await expect(rows).toHaveCount(expectedRows.length);
        for (const [index, cells] of expectedRows.entries()) {
          await expect(rows.nth(index).getByRole("cell")).toHaveText(cells);
        }
        await expectTypography(table.locator("tbody strong"), 13, 20, 700);
        await expect(table.getByRole("rowheader")).toHaveText("Total value of work recorded");
        await expect(table.locator("tfoot td")).toHaveText("₹3,19,000");
        expect(await table.locator(".numeric-column").evaluateAll(cells =>
          cells.every(cell => getComputedStyle(cell).textAlign === "right")
        )).toBe(true);
        if (width <= 390) {
          expect(await table.evaluate(region => {
            region.scrollLeft = region.scrollWidth;
            const label = region.querySelector("tfoot th span")!.getBoundingClientRect();
            const total = region.querySelector("tfoot td")!.getBoundingClientRect();
            const viewport = region.getBoundingClientRect();
            return region.scrollLeft > 0 && label.left >= viewport.left - 1 && total.right <= viewport.right + 1;
          })).toBe(true);
        }
      }
      await expect(panel.getByRole("link")).toHaveCount(0);
      await expect(panel.getByRole("button")).toHaveCount(0);
      await expect(panel).toHaveCSS("padding", "20px");
      const bottomSpace = await panel.evaluate(element => (
        element.getBoundingClientRect().bottom - element.lastElementChild!.getBoundingClientRect().bottom
      ));
      expect(bottomSpace).toBeCloseTo(20, 0);
      const cards = panel.locator(":scope > section");
      await expect(cards.first()).toHaveCSS("padding", width <= 740 ? "14px" : "14px 16px");
      expect(await cards.evaluateAll(elements => elements.slice(1).every((element, index) => (
        Math.abs(element.getBoundingClientRect().top - elements[index].getBoundingClientRect().bottom - 12) < 1
      )))).toBe(true);
      if (width === 1440 || width === 1280) {
        const heights = await panel.getByRole("row").evaluateAll(rows =>
          rows.map(row => row.getBoundingClientRect().height)
        );
        expect(Math.min(...heights), `${label} minimum row height`).toBeGreaterThanOrEqual(36);
        expect(Math.max(...heights), `${label} maximum row height`).toBeLessThanOrEqual(40);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }

    const operations = tabs.getByRole("tab", { name: "Site Operations" });
    await first.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(operations).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(first).toBeFocused();
    await page.keyboard.press("ArrowRight");
    const workforce = tabs.getByRole("tab", { name: "Workforce" });
    await expect(workforce).toBeFocused();
    await expect(workforce).toHaveCSS("outline-style", "solid");
    await expect(workforce).toHaveCSS("outline-color", "rgb(82, 87, 96)");
    await expect(panel).toHaveAccessibleName("Site Operations");
    await page.keyboard.press("Space");
    await expect(panel).toHaveAccessibleName("Workforce");
    await expect(workforce).toHaveCSS("outline-color", "rgb(82, 87, 96)");
    const employeeRows = panel.getByRole("region", { name: "Employee attendance table" }).locator("tbody tr");
    const recordedDays = await employeeRows.evaluateAll(rows => rows.map(row =>
      [...row.querySelectorAll("td")].slice(-2).reduce((total, cell) => total + Number(cell.textContent), 0)
    ));
    expect(recordedDays).toEqual([5, 5, 5]);
    if (width <= 390) {
      const table = panel.getByRole("region", { name: "Employee attendance table" });
      expect(await table.evaluate(element => {
        element.scrollLeft = element.scrollWidth - element.clientWidth;
        return element.scrollLeft > 0;
      })).toBe(true);
    }
    await page.keyboard.press("End");
    await expect(operations).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel).toHaveAccessibleName("Site Operations");
    if (scrollable || width === 1440) {
      if (width === 1440) await page.setViewportSize({ width: 390, height: 900 });
      await expect.poll(() => operations.evaluate(element => {
        const button = element.getBoundingClientRect();
        const strip = element.parentElement!.getBoundingClientRect();
        return button.left >= strip.left - 1 && button.right <= strip.right + 1;
      })).toBe(true);
      if (width === 1440) await page.setViewportSize({ width, height: 900 });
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
