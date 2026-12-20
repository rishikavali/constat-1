import { expect, test } from "@playwright/test";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import { login, setReportingPreset } from "./helpers";

for (const [width, height] of [[1440, 900], [390, 844], [320, 720]]) {
  test(`Site standing docks below the workspace through expenses and inventory at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime(new Date("2026-12-19T06:30:00Z"));
    await login(page);
    const section = page.locator("#site-standing");
    const header = section.locator(".dashboard-standing-header");
    const workspace = page.locator(".topbar");
    const selectedSite = page.locator(".desktop-project-selector .smart-select-display:visible, .project-bar .smart-select-display:visible");
    const title = header.getByRole("heading", { name: "Site standing" });
    const period = header.getByRole("button", { name: /^Site standing date range:/ });
    const onSite = page.locator(".dashboard-daily-report");
    const day = onSite.getByLabel("Choose report date");
    const expenses = section.getByRole("link", { name: "Recorded daily expenses" });
    const inventory = section.getByRole("link", { name: "Material inventory" });
    await expect(header).toHaveCount(1);
    const checkSite = async () => {
      await expect(selectedSite).toHaveText("Residential Tower — Hyderabad, Telangana");
      await expect(selectedSite).toBeInViewport({ ratio: 1 });
      await expect(header).not.toContainText(/Residential Tower|Hyderabad|Telangana/);
    };
    const checkInline = async () => {
      await expect(header).not.toHaveAttribute("data-docked");
      await checkSite();
      await expect(title).toBeVisible();
      await expect(period).toBeVisible();
    };
    await checkInline();
    const toolbarBottom = await page.locator(".topbar, .project-bar").evaluateAll(bars =>
      Math.max(...bars.map(bar => bar.getBoundingClientRect().bottom)));
    const checkDock = async () => {
      await expect(header).toHaveAttribute("data-docked");
      await checkSite();
      await expect(title).toBeInViewport({ ratio: 1 });
      await expect(period).toBeInViewport({ ratio: 1 });
      const bar = (await workspace.boundingBox())!;
      const rect = (await header.boundingBox())!;
      expect(bar.y).toBe(0);
      expect(Math.abs(rect.y - toolbarBottom)).toBeLessThan(1);
      expect(Math.abs(rect.x - bar.x)).toBeLessThan(1);
      expect(Math.abs(rect.width - bar.width)).toBeLessThan(1);
      await expect(header).toHaveCSS("background-color", await workspace.evaluate(el => getComputedStyle(el).backgroundColor));
      expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      return rect;
    };
    await onSite.getByRole("button", { name: "Previous day" }).click();
    await expect(day).toHaveValue("2026-12-18");
    await expect(period).toHaveText("All time");
    const scrollTo = (y: number) => page.evaluate(top => window.scrollTo(0, top), y);
    await scrollTo(0);
    const initial = (await header.boundingBox())!;
    const card = (await onSite.boundingBox())!;
    expect(initial.y).toBeGreaterThanOrEqual(card.y + card.height);
    const resultsTop = () => section.locator(".dashboard-standing-results").evaluate(el => el.getBoundingClientRect().top + window.scrollY);
    const initialResults = await resultsTop();
    const seam = Math.ceil(initial.y - toolbarBottom);
    await page.screenshot({ path: info.outputPath(`dashboard-top-${width}.png`) });
    await scrollTo(seam - 8);
    await checkInline();
    expect(Math.abs((await header.boundingBox())!.y - initial.y + seam - 8)).toBeLessThan(1);
    await scrollTo(seam);
    await checkDock();
    expect(Math.abs(await resultsTop() - initialResults)).toBeLessThan(1);
    await page.screenshot({ path: info.outputPath(`docked-${width}.png`) });
    await scrollTo(seam - 8);
    await checkInline();
    expect(Math.abs(await resultsTop() - initialResults)).toBeLessThan(1);
    await scrollTo(seam + 100);
    await checkDock();
    await setReportingPreset(page, "7 days");
    await expect(day).toHaveValue("2026-12-18");
    const dockedPeriod = (await period.boundingBox())!;
    await scrollTo(0);
    await checkInline();
    const inlinePeriod = (await period.boundingBox())!;
    expect(Math.abs(inlinePeriod.x - dockedPeriod.x)).toBeLessThan(1);
    expect(Math.abs(inlinePeriod.x + inlinePeriod.width - card.x - card.width)).toBeLessThan(1);
    const stockLink = await inventory.getAttribute("href");
    for (const link of [expenses, inventory]) {
      await link.evaluate(node => node.scrollIntoView({ block: "center" }));
      await expect(link).toBeInViewport();
      const rect = await checkDock();
      await expect(period).toHaveText("Last 7 days · 13–19 Dec 2026");
      expect((await section.boundingBox())!.y).toBeLessThan(0);
      expect((await link.boundingBox())!.y).toBeGreaterThan(rect.y + rect.height);
    }
    await page.screenshot({ path: info.outputPath(`inventory-${width}.png`) });
    await setReportingPreset(page, "30 days");
    await expect(period).toHaveText("Last 30 days · 20 Nov – 19 Dec 2026");
    await expect(expenses).toHaveAttribute("href", /rangeFrom=2026-11-20&rangeTo=2026-12-19/);
    await expect(inventory).toHaveAttribute("href", stockLink!);
    const custom = (await setReportingPreset(page, "Custom"))!;
    await custom.getByLabel("From", { exact: true }).fill("2026-12-14");
    await custom.getByLabel("To", { exact: true }).fill("2026-12-16");
    await custom.getByRole("button", { name: "Apply" }).click();
    await expect(custom).toBeHidden();
    await expect(period).toHaveText("14–16 Dec 2026");
    await expect(period).toBeFocused();
    await expect(day).toHaveValue("2026-12-18");
    await checkDock();
    await scrollTo(0);
    await checkInline();
    expect(Math.abs((await header.boundingBox())!.y - initial.y)).toBeLessThan(1);
    await onSite.getByRole("button", { name: "Add diary note" }).click();
    const diary = page.getByRole("dialog", { name: "Add Work Diary" });
    await expect(diary.locator('input[type="date"]')).toHaveValue("2026-12-18");
    await diary.getByRole("button", { name: "Cancel" }).click();
    await expect(diary).toBeHidden();
    await expect(period).toHaveText("14–16 Dec 2026");
    await page.goto("/on-site");
    await expect(onSite).toBeVisible();
    await expect(header).toHaveCount(0);
    await scrollTo(500);
    await expect(workspace).toBeInViewport({ ratio: 1 });
    await expect(selectedSite).toBeInViewport({ ratio: 1 });
  });
}

test("Site standing labels its applied dates independently of the On site day", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-12-19T06:30:00Z"));
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  const header = page.locator(".dashboard-standing-header");
  const standing = header.getByRole("button", { name: /^Site standing date range:/ });
  const onSite = page.locator(".dashboard-daily-report");
  const drillDown = page.locator(".dashboard-standing-results").getByRole("link", { name: "Employees present" });
  await expect(standing).toHaveText("All time");
  for (const [preset, from, dates] of [
    ["7 days", "2026-12-13", "13–19 Dec 2026"],
    ["30 days", "2026-11-20", "20 Nov – 19 Dec 2026"],
  ]) {
    await standing.click();
    await page.getByRole("menuitem", { name: preset, exact: true }).click();
    await expect(standing).toHaveText(`Last ${preset} · ${dates}`);
    const link = await drillDown.getAttribute("href");
    const params = new URL(link!, page.url()).searchParams;
    expect(params.get("rangeFrom")).toBe(from);
    expect(params.get("rangeTo")).toBe("2026-12-19");
    await onSite.getByRole("button", { name: "Previous day" }).click();
    await expect(onSite.getByLabel("Choose report date")).toHaveValue(preset === "7 days" ? "2026-12-18" : "2026-12-17");
    await expect(standing).toHaveText(`Last ${preset} · ${dates}`);
    await expect(drillDown).toHaveAttribute("href", link!);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await header.evaluate(el => {
        const title = el.querySelector("h1")!.getBoundingClientRect();
        const trigger = el.querySelector("button")!;
        const box = trigger.getBoundingClientRect();
        return (box.left >= title.right || box.top >= title.bottom) && trigger.scrollWidth <= trigger.clientWidth &&
          box.right <= el.getBoundingClientRect().right + 1 && el.scrollWidth <= el.clientWidth;
      })).toBe(true);
      await header.screenshot({ path: info.outputPath(`standing-${preset.split(" ")[0]}-${width}.png`) });
    }
  }
});

test("Dashboard keeps its date controls aligned and independent in both themes", async ({ page }, info) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await page.waitForURL(/\/dashboard(?:\?|$)/);
  const dashboard = page.locator(".dashboard-page");
  const onSite = dashboard.locator(".dashboard-daily-report--overview");
  const heading = onSite.getByRole("heading", { level: 1 });
  const dailyDate = onSite.getByLabel("Choose report date");
  const standing = page.getByRole("button", { name: /^Site standing date range:/ });
  const work = dashboard.getByRole("row", { name: /Earth Work/ });
  await expect(standing).toContainText("All time");
  await expect(work.getByRole("cell", { name: "39.5", exact: true })).toBeVisible();

  const current = today();
  const previous = shiftDay(current, -1);
  const future = shiftDay(current, 1);
  const futureLabel = onSite.getByText("Future date", { exact: true });
  await expect(heading).toHaveText("Today on site");
  await onSite.getByRole("button", { name: "Previous day" }).click();
  await expect(dailyDate).toHaveValue(previous);
  await expect(heading).toHaveText("On site");
  await expect(onSite.getByText(displayDate(previous), { exact: true })).toHaveCount(1);
  await expect(futureLabel).toHaveCount(0);
  await onSite.getByRole("button", { name: "Next day" }).click();
  await expect(dailyDate).toHaveValue(current);
  await expect(heading).toHaveText("Today on site");
  await expect(futureLabel).toHaveCount(0);
  await onSite.getByRole("button", { name: "Next day" }).click();
  await expect(dailyDate).toHaveValue(future);
  await expect(heading).toHaveText("On site");
  await expect(futureLabel).toBeVisible();
  await expect(onSite.getByRole("button", { name: "Record usage", exact: true })).toBeVisible();
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const labelLayout = await futureLabel.evaluate(label => {
      const notice = label.getBoundingClientRect();
      const picker = label.closest("label")!.getBoundingClientRect();
      const value = label.previousElementSibling!.getBoundingClientRect();
      return {
        fits: notice.right < picker.right && notice.bottom < picker.bottom,
        wraps: notice.top >= value.bottom,
      };
    });
    expect(labelLayout).toEqual({ fits: true, wraps: width === 320 });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await onSite.getByRole("button", { name: "Today", exact: true }).click();
  await expect(heading).toHaveText("Today on site");
  await expect(futureLabel).toHaveCount(0);

  async function pickRange(from: string, to: string) {
    await standing.click();
    await page.getByRole("menuitem", { name: "Custom", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Custom date range" });
    await dialog.getByLabel("From", { exact: true }).fill(from);
    await dialog.getByLabel("To", { exact: true }).fill(to);
    await dialog.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(standing).toBeFocused();
  }

  const longDate = "2024-11-29";
  const longRangeEnd = "2025-11-23";
  await pickRange(longDate, longRangeEnd);
  await expect(dailyDate).toHaveValue(current);
  const appliedRange = `${displayDate(longDate)} – ${displayDate(longRangeEnd)}`;
  await expect(standing).toHaveText(appliedRange);
  await dailyDate.fill(longDate);
  await expect(dailyDate).toHaveValue(longDate);
  await expect(heading).toHaveText("On site");
  await expect(onSite.getByText("No machinery usage recorded for this day.")).toBeVisible();
  await expect(standing).toContainText(appliedRange);

  for (const theme of ["light", "dark"] as const) {
    await page.evaluate(value => localStorage.setItem("constat.appearance.v1", value), theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(dailyDate).toHaveValue(longDate);
    await expect(standing).toContainText(appliedRange);

    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await heading.evaluate(title => {
        const bounds = title.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(title);
        const content = text.getBoundingClientRect();
        return content.left >= bounds.left - 1 && content.right <= bounds.right + 1;
      })).toBe(true);
      const standingLayout = await dashboard.locator(".dashboard-standing-header .page-heading").evaluate(header => {
        const title = header.querySelector("h1")!.getBoundingClientRect();
        const filter = header.querySelector("button")!.getBoundingClientRect();
        return {
          centered: Math.abs((title.top + title.bottom) - (filter.top + filter.bottom)) <= 2,
          sideBySide: title.right < filter.left,
          rightAligned: Math.abs(filter.right - header.getBoundingClientRect().right) <= 1,
        };
      });
      expect(standingLayout).toEqual({ centered: true, sideBySide: true, rightAligned: true });

      const dailyLayout = await onSite.getByRole("group", { name: "Daily report date" }).evaluate(controls => {
        const [navigation, todayButton] = Array.from(controls.children);
        const [previous, picker, next] = Array.from(navigation.children, child => child.getBoundingClientRect());
        const today = todayButton.getBoundingClientRect();
        const visibleDate = controls.querySelector("label span")!.getBoundingClientRect();
        return {
          segmented: Math.abs(previous.right - picker.left) <= 1 && Math.abs(picker.right - next.left) <= 1 && next.right < today.left,
          oneRow: [previous, next, today].every(button => Math.abs((button.top + button.bottom) - (picker.top + picker.bottom)) <= 2),
          dateFits: visibleDate.right <= picker.right && visibleDate.top >= picker.top && visibleDate.bottom <= picker.bottom,
          rightAligned: Math.abs(today.right - controls.parentElement!.getBoundingClientRect().right) <= 1,
        };
      });
      expect(dailyLayout).toEqual({ segmented: true, oneRow: true, dateFits: true, rightAligned: true });
      expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))).toBe(width);
      await expect(dashboard.getByText(/^Reporting period ·/)).toHaveCount(0);
      await expect(dashboard.getByRole("link", { name: /Customize/ })).toHaveCount(0);
      await expect(dashboard.getByRole("button", { name: /Customize/ })).toHaveCount(0);

      await standing.click();
      const menu = page.getByRole("menu", { name: "Site standing date range" });
      await expect(menu.getByRole("menuitem")).toHaveText(["All time", "7 days", "30 days", "Custom"]);
      await expect(menu.getByText(appliedRange, { exact: true })).toBeVisible();
      const box = (await menu.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
  }

  const recordedDay = shiftDay(current, -2);
  await pickRange(recordedDay, recordedDay);
  await expect(dailyDate).toHaveValue(longDate);
  await expect(work.getByRole("cell", { name: "19.5", exact: true })).toBeVisible();
  await onSite.getByRole("button", { name: "Today", exact: true }).click();
  await expect(dailyDate).toHaveValue(current);
  await expect(heading).toHaveText("Today on site");
  await expect(standing).toContainText(new RegExp(displayDate(recordedDay).replace(/Sep(?:t)?/, "Sept?")));
  await expect(work.getByRole("cell", { name: "19.5", exact: true })).toBeVisible();

  await standing.click();
  await page.getByRole("menuitem", { name: "All time", exact: true }).click();
  await expect(standing).toHaveText("All time");
  await expect(dashboard.getByRole("heading", { name: "Total work done", exact: true })).toBeVisible();
  await expect(work.getByRole("cell", { name: "39.5", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(standing).toContainText("All time");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({ path: info.outputPath("dashboard-mobile-dark.png"), fullPage: true });
  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "light"));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  await expect(standing).toContainText("All time");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.screenshot({ path: info.outputPath("dashboard-desktop-light.png"), fullPage: true });
});
