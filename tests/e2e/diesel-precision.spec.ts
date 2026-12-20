import { expect, test } from "@playwright/test";
import catalog from "../../src/lib/default-tracking-catalog.json" with { type: "json" };
import { shiftDay } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";
import type { DefaultMetricOverride } from "../../src/lib/tracking-workspace";
import { login, setReportingPreset } from "./helpers";

for (const configured of [false, true]) {
  test(`Diesel Log preserves ${configured ? "configured" : "standard"} litres from totals to saved details`, async ({ page }, info) => {
    expect(new URL(info.project.use.baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
    await login(page);
    const date = await page.getByLabel("Choose report date").inputValue();
    const smallest = configured ? "0.0000001" : "0.000001";
    const total = configured ? "120.0002501" : "120.000251";
    const definition: DefaultMetricOverride = {
      id: "diesel", name: "Diesel Log", group: "Machinery", version: 2,
      description: catalog.diesel.description, parameters: catalog.diesel.parameters as DefaultMetricOverride["parameters"],
    };
    await page.evaluate(({ configured, date, older, smallest, definition }) => {
      const key = "constat.database.v1";
      const db: Database = JSON.parse(localStorage.getItem(key)!);
      const fill = db.diesel[0];
      db.diesel = [{ ...fill, date: older, litres: 9.996, costPerLitre: 100, amount: 999.60 }];
      for (const [index, litres] of ["64.000250", "56.000", smallest].entries()) {
        const id = `precision-${index}`;
        if (configured) {
          db.defaultTrackingEntries.push({
            id, date, metricId: "diesel", definition, projectId: fill.projectId,
            createdAt: fill.createdAt, updatedAt: fill.updatedAt,
            values: { date, machineId: fill.machineId, litres, costPerLitre: "100", meterReading: "133.000001" },
          });
        } else {
          db.diesel.push({ ...fill, id, date, litres: Number(litres), costPerLitre: 100,
            amount: [6400.03, 5600, 0][index], meterReading: 133.000001, meterUnit: "Hours" });
        }
      }
      localStorage.setItem(key, JSON.stringify(db));
    }, { configured, date, older: shiftDay(date, -9), smallest, definition });
    await page.reload();
    const summary = page.getByRole("region", { name: "Diesel filled", exact: true });
    const cost = page.getByRole("region", { name: "Diesel cost", exact: true });
    await setReportingPreset(page, "All time");
    await expect(summary.locator(".summary-measure")).toHaveText("130.00 L");
    await expect(cost.locator(".summary-measure")).toHaveText("₹13,000");
    await setReportingPreset(page, "7 days");
    await expect(summary.locator(".summary-measure")).toHaveText("120.00 L");
    await expect(cost.locator(".summary-measure")).toHaveText("₹12,000");
    await expect(cost.getByText("From Diesel Log", { exact: true })).toBeVisible();
    await summary.getByRole("link").click();
    await expect(page).toHaveURL(url => url.pathname === "/diesel" && url.searchParams.get("rangeTo") === date &&
      url.searchParams.get("rangeFrom") === shiftDay(date, -6));
    const rows = page.locator(".diesel-record-table:visible tbody tr");
    await expect(rows).toHaveCount(3);
    for (const quantity of ["56", "64.00025", smallest]) {
      await expect(rows.getByText(quantity, { exact: true })).toBeVisible();
    }
    await rows.filter({ hasText: "64.00025" }).getByRole("button", { name: /^View / }).click();
    const details = page.getByRole("dialog", { name: /^Diesel entry/ });
    await expect(details.getByText("64.00025 L", { exact: true })).toBeVisible();
    if (!configured) {
      await expect(details.getByText("₹6,400.03", { exact: true })).toBeVisible();
      await expect(details.getByText("133.000001 h", { exact: true })).toBeVisible();
    }
    await details.getByRole("button", { name: "Close", exact: true }).first().click();
    await page.goto("/tracking-groups/Machinery");
    await page.getByRole("button", { name: /^Machinery date range:/ }).click();
    await page.getByRole("menuitem", { name: "7 days", exact: true }).click();
    await expect(page.locator(".machinery-overview-diesel-totals")).toContainText(`${total} L`);
    await expect(page.locator(".machinery-overview-diesel-table tbody .machinery-overview-number")).toHaveText(total);
  });
}
