import { expect, type Page, type TestInfo } from "@playwright/test";
import { displayDate, shiftDay, today } from "../../src/lib/format";
import { setReportingPreset } from "./helpers";

export async function checkRegisterStock(page: Page, info: TestInfo, inventory: string[]) {
  const [name, received, consumed, balance, unit] = inventory;
  const stock = page.getByRole("region", { name: "Available stock", exact: true });
  const expected = [balance, received, consumed].map(value => `${value} ${unit}`);
  const amounts = stock.locator("dd");
  const toolbar = page.locator(".register-toolbar");
  const table = page.locator(".material-record-table");
  const day = displayDate(shiftDay(today(), -2));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
    await expect(stock).toHaveCount(1);
    await expect(stock.getByText("All recorded dates")).toBeVisible();
    await expect(stock.locator("dt")).toHaveText(["Available stock", "Received", "Consumed"]);
    await expect(amounts).toHaveText(expected);
    await expect(table.locator("tbody tr").first()).toBeVisible();
    const box = (await stock.boundingBox())!;
    const heading = (await page.locator(".records-heading").boundingBox())!;
    const frame = (await table.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(heading.y + heading.height);
    expect(box.y + box.height).toBeLessThanOrEqual((await toolbar.boundingBox())!.y);
    expect(box.x).toBeCloseTo(frame.x, 0);
    expect(box.width).toBeCloseTo(frame.width, 0);
    expect(await stock.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const [available, receipt, usage] = await amounts.evaluateAll(cells =>
      cells.map(cell => cell.getBoundingClientRect().top));
    expect(receipt).toBe(usage);
    if (width === 1440) expect(available).toBe(receipt);
    else expect(available).toBeLessThan(receipt);
    await page.screenshot({ path: info.outputPath(`stock-${name}-${width}.png`) });

    const search = toolbar.getByRole("textbox");
    await search.fill("nonexistent receipt");
    await expect(page.getByRole("heading", { name: "No matching records" })).toBeVisible();
    await expect(amounts).toHaveText(expected);
    await search.clear();
    const range = (await setReportingPreset(page, "Custom"))!;
    await range.getByLabel("From", { exact: true }).fill(day);
    await range.getByLabel("To", { exact: true }).fill(day);
    await range.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByRole("heading", { name: "No records in this period" })).toBeVisible();
    await expect(stock).toBeVisible();
    await expect(amounts).toHaveText(expected);
    await setReportingPreset(page, "All time");
  }
}
