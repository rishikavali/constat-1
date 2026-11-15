import { expect, test, type Page } from "@playwright/test";
import { kolkataDay } from "@/lib/dashboard-date-range";
import { shiftDay } from "@/lib/format";

async function overviewFixture(page: Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const today = kolkataDay();
  const yesterday = shiftDay(today, -1);
  await page.evaluate(({ today, yesterday }) => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const site = db.projects[0].id;
    const stamp = new Date().toISOString();
    const fields = (count: number) => count
      ? Array.from({ length: count }, (_, index) => ({
          id: `field-${index + 1}`, name: index === 0 ? "Concrete Poured" : `Field ${index + 1}`,
          dataType: "number", unit: index === 0 ? "m³" : index === 1 ? "running ft" : "bags",
          required: false, showOnDashboard: true,
        }))
      : [{ id: "note", name: "Note", dataType: "text", unit: "", required: true, showOnDashboard: false }];
    const names = [["qa-zero", "Notes only", 0], ["qa-one", "One total", 1],
      ["qa-three", "Three totals", 3], ["qa-five", "Five totals", 5]] as const;
    for (const [id, name, count] of names) {
      const parameters = fields(count);
      const definition = { id, projectId: site, name, description: "", status: "Active",
        metricRole: count ? "activity" : "register", dataType: "text", unit: "", showOnDashboard: false,
        parameters, createdAt: stamp, updatedAt: stamp };
      db.customTrackingDefinitions.push(definition);
      const values = Object.fromEntries(parameters.map((field, index) => [field.id, count ? String((index + 1) * 10) : "Checked"]));
      db.customTrackingEntries.push({ id: `${id}-today`, projectId: site, definitionId: id,
        date: today, value: "", values, definition, createdAt: stamp, updatedAt: stamp });
      if (id === "qa-five") db.customTrackingEntries.push({
        id: `${id}-yesterday`, projectId: site, definitionId: id, date: yesterday,
        value: "", values: { "field-1": "5" }, definition, createdAt: stamp, updatedAt: stamp,
      });
    }
    const current = db.trackingWorkspaces.find((row: { projectId: string }) => row.projectId === site) ?? {
      id: site, projectId: site, defaultsVersion: 2, hiddenItems: [], customItems: [],
      createdAt: stamp, updatedAt: stamp,
    };
    current.groups = [...(current.groups ?? []), { id: "qa-overview", name: "QA Overview", description: "" }];
    current.customItems = [...(current.customItems ?? []), ...names.map(([id]) => ({ definitionId: id, group: "qa-overview", hidden: false }))];
    db.trackingWorkspaces = [...db.trackingWorkspaces.filter((row: { projectId: string }) => row.projectId !== site), current];
    localStorage.setItem(key, JSON.stringify(db));
  }, { today, yesterday });
  await page.goto("/tracking-groups/qa-overview");
  await expect(page.getByRole("heading", { name: "QA Overview", level: 1 })).toBeVisible();
}

for (const { name, width, height } of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) test(`custom group totals render and expand at ${name} width`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height });
  await overviewFixture(page);
  const card = (heading: string) => page.locator(".group-stat-card").filter({
    has: page.getByRole("heading", { name: heading, exact: true }),
  });
  const zero = card("Notes only");
  await expect(zero.locator("dt")).toHaveText("Records");
  await expect(zero.locator("dd")).toHaveText("1");
  await expect(zero.getByRole("link", { name: "View records for Notes only" })).toBeVisible();
  const one = card("One total");
  await expect(one.locator("dt")).toHaveText("Concrete Poured");
  await expect(one.locator("dd")).toHaveText("10 m³");
  await expect(one.getByRole("button", { name: /more totals/ })).toHaveCount(0);
  const three = card("Three totals");
  await expect(three.locator("dt")).toHaveText(["Concrete Poured", "Field 2", "Field 3"]);
  const five = card("Five totals");
  await expect(five.locator("dt")).toHaveText(["Concrete Poured", "Field 2", "Field 3"]);
  await five.getByRole("button", { name: "Show 2 more totals" }).click();
  await expect(five.locator("dt")).toHaveText(["Concrete Poured", "Field 2", "Field 3", "Field 4", "Field 5"]);
  const layout = await five.locator("dl").evaluate((element) => ({
    columns: getComputedStyle(element).gridTemplateColumns.split(" ").length,
    dividers: [...element.children].slice(0, 3).map((child) => getComputedStyle(child).borderLeftWidth),
  }));
  expect(layout.columns).toBe(name === "mobile" ? 2 : 3);
  expect(layout.dividers).toEqual(name === "mobile" ? ["0px", "1px", "0px"] : ["0px", "1px", "1px"]);
  expect(await one.locator("dl > div").evaluate((element) => getComputedStyle(element).borderLeftWidth)).toBe("0px");
  await page.screenshot({ path: testInfo.outputPath("expanded-overview.png"), fullPage: true });
  await five.getByRole("button", { name: "Show less" }).click();
  await expect(five.locator("dt")).toHaveCount(3);

  if (name === "desktop") await page.getByRole("combobox", { name: "Date range" }).selectOption("7 days");
  else {
    await page.getByRole("button", { name: /^Date range:/ }).click();
    const sheet = page.getByRole("dialog", { name: "Date range" });
    await sheet.getByRole("radio", { name: "7 days" }).check();
    await sheet.getByRole("button", { name: "Apply" }).click();
  }
  await expect(five.locator("dd").first()).toHaveText("15 m³");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await five.getByRole("link", { name: "View records for Five totals" }).click();
  await expect(page).toHaveURL(/\/custom-tracking\/qa-five$/);
  await expect(page.getByRole("heading", { name: "Five totals", level: 1 })).toBeVisible();
});
