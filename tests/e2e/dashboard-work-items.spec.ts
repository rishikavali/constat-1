import { expect, test } from "@playwright/test";
import { shiftDay, today } from "../../src/lib/format";
import { login, openWorkEntry, setReportingPreset } from "./helpers";

test("Site standing keeps recorded zeroes and reveals empty work items in register order", async ({ page }, info) => {
  await login(page);
  await page.goto("/work-log");
  await page.getByRole("tab", { name: "Work items" }).click();
  for (const name of ["Paving", "Backfill"]) {
    await page.getByRole("button", { name: "Add work item" }).click();
    const form = page.getByRole("dialog", { name: "Add work item" });
    await form.getByRole("textbox", { name: /Work item name/ }).fill(name);
    await form.getByRole("combobox", { name: /^Unit/ }).click();
    await form.getByRole("listbox", { name: /^Unit/ }).getByRole("option", { name: "m³" }).click();
    await form.getByRole("spinbutton", { name: /Rate per m³/ }).fill("100");
    await form.getByRole("button", { name: "Add work item" }).click();
    await expect(form).toBeHidden();
  }
  await page.getByRole("tab", { name: "Entries" }).click();
  const entry = await openWorkEntry(page, "Backfill");
  await entry.getByRole("spinbutton", { name: /Quantity executed/ }).fill("0");
  await entry.getByRole("button", { name: "Save entry" }).click();
  await expect(entry).toBeHidden();

  await page.goto("/dashboard");
  const card = page.getByRole("region", { name: /^(Total work done|Work done in selected period)$/ });
  const items = card.getByRole("table").getByRole("link");
  const total = card.locator(".dashboard-work-value-footer strong");
  const show = card.getByRole("button", { name: "Show 1 item with no entries" });
  const hide = card.getByRole("button", { name: "Hide 1 item with no entries" });
  await expect(items).toHaveText(["Earth Work", "Backfill"]);
  await expect(card.getByRole("row", { name: /Backfill/ }).getByRole("cell", { name: "0", exact: true })).toBeVisible();
  await expect(total).toHaveText("₹11,257.5");
  await card.screenshot({ path: info.outputPath("work-collapsed.png") });
  await show.click();
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  await expect(items).toHaveText(["Earth Work", "Paving", "Backfill"]);
  await expect(card.getByRole("row", { name: /Paving/ }).getByRole("cell")).toHaveText(["2", "Paving", "—", "m³", "₹100", "—"]);
  await expect(total).toHaveText("₹11,257.5");
  await hide.click();
  await expect(items).toHaveText(["Earth Work", "Backfill"]);
  await show.click();

  const day = shiftDay(today(), -1);
  const range = (await setReportingPreset(page, "Custom"))!;
  await range.getByLabel("From", { exact: true }).fill(day);
  await range.getByLabel("To", { exact: true }).fill(day);
  await range.getByRole("button", { name: "Apply" }).click();
  await expect(card.getByText("No work recorded for this period", { exact: true })).toBeVisible();
  await expect(card.getByRole("table")).toHaveCount(0);
  const revealAll = card.getByRole("button", { name: "Show 3 items with no entries" });
  await expect(revealAll).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 390, height: 844 });
  await card.screenshot({ path: info.outputPath("work-empty-narrow.png") });
  await revealAll.click();
  await expect(items).toHaveText(["Earth Work", "Paving", "Backfill"]);
  await expect(card.getByRole("button", { name: "Hide 3 items with no entries" })).toBeInViewport();
  expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await card.screenshot({ path: info.outputPath("work-expanded-narrow.png") });
  await card.getByRole("link", { name: "Earth Work", exact: true }).click();
  await expect(page).toHaveURL(/\/work-log\?item=demo-earth-work/);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
    period: "Custom", rangeFrom: day, rangeTo: day, reportSite: "project-demo",
  });
});
