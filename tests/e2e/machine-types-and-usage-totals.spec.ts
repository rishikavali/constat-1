import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { shiftDay, today } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";

const date = today();
const yesterday = shiftDay(date, -1);
const usageColumns = ["Sl. No.", "Date", "Machine", "Machine type", "Opening meter", "Closing meter", "Usage"];
const dieselColumns = ["Sl. No.", "Date", "Machine", "Machine type", "Quantity", "Amount"];

test.beforeEach(async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(({ date, yesterday }) => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    const [rig, mixer] = db.machines;
    rig.type = "Long-reach tracked loader";
    rig.meterUnit = "Kilometres";
    mixer.status = "Inactive";
    const sample = db.defaultTrackingEntries.find(row => row.metricId === "daily-machinery-usage")!;
    const usage = (id: string, savedDate: string, machineId: string, machineName: string, unit: string, quantity: string) => ({
      ...sample, id, date: savedDate,
      values: { date: savedDate, machineId, machineName, status: "Used", method: "Direct entry", unit, quantity, opening: "", closing: "", remarks: "" },
    });
    db.defaultTrackingEntries = db.defaultTrackingEntries.filter(row => row.metricId !== "daily-machinery-usage");
    db.defaultTrackingEntries.push(
      { ...usage("qa-hours", date, rig.id, "Former Excavator", "", "10"), meterUnit: "Hours" },
      usage("qa-km", yesterday, rig.id, rig.name, "Kilometres", "120"),
      usage("qa-zero", date, mixer.id, mixer.name, "Hours", "0"),
      usage("qa-missing-machine", yesterday, "removed-machine", "Retired site rig", "Hours", "4"),
    );
    localStorage.setItem(key, JSON.stringify(db));
  }, { date, yesterday });
});

test("machine types and saved usage units stay readable across registers, summaries and Dashboard", async ({ page }, info) => {
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate(value => localStorage.setItem("constat.appearance.v1", value), theme);
    for (const [route, selector, headers] of [
      ["/machinery", ".machinery-records-table thead th", ["Sl. No.", "Machine", "Machine type", "Identification", "Meter unit", "Status"]],
      ["/diesel", ".diesel-record-table thead th", dieselColumns],
      ["/daily-machinery-usage", ".machinery-usage-records-table thead th", usageColumns],
      ["/tracking-groups/Machinery", ".machinery-overview-usage-table thead th", ["Sl. No.", "Machine", "Machine type", "Total usage"]],
      ["/dashboard", ".dashboard-daily-report .dashboard-machine-table thead th", ["Machine", "Machine type", "Usage"]],
    ] as const) {
      await page.goto(route);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator(selector)).toHaveText([...headers]);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${route} at ${width}px in ${theme}`).toBe(width);
        const type = page.locator(selector).filter({ hasText: "Machine type" });
        await expect(type).toHaveCSS("text-align", "left");
        await type.scrollIntoViewIfNeeded();
        expect(await type.evaluate(cell => {
          const scroll = cell.closest(".table-scroll, .machinery-overview-table-wrap")!;
          const box = scroll.getBoundingClientRect();
          const heading = cell.getBoundingClientRect();
          return heading.left >= box.left - 1 && heading.right <= box.right + 1;
        })).toBe(true);
        if (route === "/dashboard" && width !== 320) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({ path: info.outputPath(`dashboard-summary-${width}-${theme}.png`), fullPage: true });
        }
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/tracking-groups/Machinery?period=All+time");
  const summary = page.getByRole("region", { name: "Machinery Usage", exact: true });
  await expect(summary.locator(".summary-figures dt")).toHaveText(["Recorded hours", "Recorded distance", "Machines used"]);
  await expect(summary.locator(".summary-figures .summary-measure")).toHaveText(["14 h", "120 km", "3"]);
  const rig = summary.getByRole("row").filter({ hasText: "Long-reach tracked loader" });
  await expect(rig.locator("td").last()).toHaveText(/10 h\s*120 km/);
  const summaryDiesel = page.locator(".machinery-overview-diesel-table");
  await expect(summaryDiesel.getByRole("columnheader")).toHaveText(["Sl. No.", "Machine", "Machine type", "Total litres", "Total cost"]);
  await expect(summary.getByRole("row").filter({ hasText: "Retired site rig" }).getByRole("cell").nth(1)).toHaveText("—");
  await rig.getByRole("link", { name: "Excavator 01" }).click();
  await expect(page).toHaveURL(/\/daily-machinery-usage\?machineId=machine-1&period=All\+time/);
  await expect(page.locator(".machinery-usage-records-table tbody tr")).toHaveCount(2);

  await page.goto("/dashboard");
  const onSite = page.getByRole("region", { name: "Today on site", exact: true });
  await expect(onSite.locator(".dashboard-machine-table")).toContainText("10 h");
  await expect(onSite.locator(".dashboard-machine-table")).toContainText("0 h");
  await expect(onSite.locator(".dashboard-machine-table")).not.toContainText("120 km");
  await onSite.getByRole("button", { name: "Previous day" }).click();
  const previousDay = page.getByRole("region", { name: "On site", exact: true });
  await expect(previousDay.getByLabel("Choose report date")).toHaveValue(yesterday);
  await expect(previousDay.locator(".dashboard-machine-table")).toContainText("120 km");
  await expect(previousDay.locator(".dashboard-machine-table")).toContainText("Retired site rig");
  const standing = page.locator("#site-standing");
  await expect(standing.locator(".dashboard-machine-table").getByRole("row").filter({ hasText: "Long-reach tracked loader" }))
    .toContainText(/10 h\s*120 km/);
  await expect(standing.getByRole("link", { name: "Total work done" })).toHaveAttribute("href", /\/work-log\?period=All\+time/);
});

test("machine type search, details, forms and report exports use the linked machine", async ({ page }) => {
  for (const [route, title, action, formTitle, headers, reportId] of [
    ["/diesel", "Diesel entry", "Record diesel", "Record diesel", dieselColumns, "diesel"],
    ["/daily-machinery-usage", "Machinery Usage", "Record one machine", "Record usage", usageColumns, "daily-machinery-usage"],
  ] as const) {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(`${route}?period=All+time`);
    const register = page.getByRole("region", { name: "Records table" });
    await page.getByPlaceholder("Search records…").fill("long-reach tracked");
    await expect(register.getByRole("cell", { name: "Long-reach tracked loader", exact: true }).first()).toBeVisible();
    await expect(register).not.toContainText("Concrete Mixer 01");
    if (reportId === "daily-machinery-usage") {
      await page.getByPlaceholder("Search records…").fill("Former Excavator");
      await expect(register.getByRole("row").last()).toContainText("Excavator 01");
      await expect(register.getByText("Recorded as Former Excavator")).toBeVisible();
      await expect(register.getByRole("row")).toHaveCount(2);
      await page.getByPlaceholder("Search records…").fill("Excavator 01");
      await expect(register.getByRole("row")).toHaveCount(3);
    }
    await register.getByRole("button", { name: /View/ }).first().press("Enter");
    const details = page.getByRole("dialog", { name: new RegExp(title) });
    await expect(details).toContainText("Long-reach tracked loader");
    if (reportId === "daily-machinery-usage") {
      await expect(details).toContainText("10 h");
      await expect(details).toContainText("Recorded as Former Excavator");
      await details.getByRole("button", { name: "Edit record", exact: true }).click();
      const edit = page.getByRole("dialog", { name: "Edit usage", exact: true });
      await expect(edit.getByText("Saved direct usage: 10 h. Enter meter readings to replace it.")).toBeVisible();
      await expect(edit.getByLabel("Opening meter (h)")).toBeVisible();
      await edit.getByRole("button", { name: "Cancel", exact: true }).click();
    } else {
      await details.getByRole("button", { name: "Close", exact: true }).last().click();
    }

    await page.getByRole("button", { name: action, exact: true }).click();
    const form = page.getByRole("dialog", { name: formTitle, exact: true });
    await form.getByRole("combobox", { name: "Machine" }).selectOption("machine-1");
    await expect(form.getByText("Machine type: Long-reach tracked loader")).toBeVisible();
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("alertdialog", { name: "Unsaved changes" }).getByRole("button", { name: "Discard changes" }).click();
    if (reportId === "daily-machinery-usage") {
      await page.getByRole("button", { name: "Record multiple machines", exact: true }).click();
      const batch = page.getByRole("dialog", { name: "Record daily machinery usage" });
      await expect(batch.getByText("Machine type: Long-reach tracked loader")).toBeVisible();
      await batch.getByRole("button", { name: "Cancel", exact: true }).click();
    }

    await page.goto("/data");
    await page.getByRole("combobox", { name: "Report", exact: true }).selectOption(reportId);
    const reportSearch = page.getByRole("textbox", { name: "Search report records" });
    await reportSearch.fill("Long-reach tracked");
    const preview = page.getByRole("region", { name: "Report preview" });
    await expect(preview.getByRole("columnheader")).toHaveText(headers);
    await expect(preview).toContainText("Long-reach tracked loader");
    await expect(preview).not.toContainText("Concrete Mixer 01");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export report", exact: true }).click();
    const csv = await readFile((await (await download).path())!, "utf8");
    expect(csv).toContain(headers.map(column => `"${column}"`).join(","));
    expect(csv).toContain('"Excavator 01","Long-reach tracked loader"');
    expect(csv).not.toContain("Concrete Mixer 01");

    if (reportId === "daily-machinery-usage") {
      await expect(preview).toContainText("Recorded hours10 h");
      await expect(preview).toContainText("Recorded distance120 km");
      expect(csv).toContain('"Recorded hours","10 h"');
      expect(csv).toContain('"Recorded distance","120 km"');
      expect(csv).toContain('"Machines used","1"');
      const format = page.getByRole("combobox", { name: "Format" });
      await format.selectOption("xlsx");
      const spreadsheet = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export report", exact: true }).click();
      const file = (await (await spreadsheet).path())!;
      const cells = execFileSync("unzip", ["-p", file, "xl/sharedStrings.xml"], { encoding: "utf8" });
      expect(cells).toContain("Machine type");
      expect(cells).toContain("Long-reach tracked loader");
      expect(cells).toContain("120 km");
      await format.selectOption("pdf");
      const print = page.waitForEvent("popup");
      await page.getByRole("button", { name: "Print / Save as PDF", exact: true }).click();
      const printed = await print;
      await expect(printed.getByRole("table").first().getByRole("columnheader")).toHaveText(usageColumns);
      await expect(printed.getByRole("table").last()).toContainText("120 km");
      await printed.close();
    }
  }
});
