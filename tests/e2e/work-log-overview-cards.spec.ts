import { openWorkEntry, setReportingPreset } from "./helpers";
import { expect, test } from "@playwright/test";

test("Work Log keeps both destinations and totals saved Work Sheet entries by period", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-activities");
  await expect(page.getByRole("region", { name: "Work Sheet", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Work Diary", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add work item" })).toHaveCount(0);
  await page.getByRole("link", { name: "Work Sheet", exact: true }).click();
  await page.getByRole("tab", { name: "Work items", exact: true }).click();
  await page.getByRole("button", { name: "Add work item" }).click();
  const form = page.getByRole("dialog", { name: "Add work item" });
  await form.getByRole("textbox", { name: /Work item name/ }).fill("Piling");
  await form.getByRole("combobox", { name: /Unit/ }).click();
  await form.getByRole("listbox", { name: /Unit/ }).getByRole("option", { name: "Add custom unit…" }).click();
  await form.getByRole("textbox", { name: /Custom unit/ }).fill("running ft");
  await form.getByRole("button", { name: "Add work item" }).click();
  await expect(page.getByRole("row", { name: /Piling/ })).toHaveCount(1);
  const row = page.getByRole("row", { name: /Piling/ });
  await expect(row).toContainText("running ft");
  await page.getByRole("tab", { name: "Entries", exact: true }).click();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  for (const [date, quantity] of [[yesterday, "12.5"], [today, "7.5"]]) {
    const entry = await openWorkEntry(page, "Piling");
    await entry.locator('input[type="date"]').fill(date);
    await entry.getByRole("spinbutton", { name: /Quantity executed/ }).fill(quantity);
    await entry.getByRole("button", { name: "Save entry" }).click();
  }
  await page.goto("/work-activities");
  const total = page.getByRole("region", { name: "Work Sheet", exact: true }).getByRole("row", { name: /Piling/ });
  await setReportingPreset(page, "Today");
  await expect(total).toContainText("7.5");
  await setReportingPreset(page, "All time");
  await expect(total).toContainText("20");
  await page.reload();
  await expect(total).toContainText("20");
});
