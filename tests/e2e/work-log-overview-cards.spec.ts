import { setReportingPreset } from "./helpers";
import { expect, test } from "@playwright/test";

test("Work Log keeps two cards while Work Sheet totals saved items by period", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-activities");
  await expect(page.locator(".work-log-overview-cards .group-stat-card")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Add work item" })).toHaveCount(0);
  await page.getByRole("link", { name: /Open Work Sheet/ }).click();
  await page.getByRole("button", { name: "Add work item" }).first().click();
  const form = page.getByRole("dialog", { name: "Add work item" });
  await form.getByRole("textbox", { name: /Description of work/ }).fill("Piling");
  await form.getByRole("combobox", { name: /Unit/ }).click();
  await form.getByRole("listbox", { name: /Unit/ }).getByRole("option", { name: "Add custom unit…" }).click();
  await form.getByRole("textbox", { name: /Custom unit/ }).fill("running ft");
  await form.getByRole("button", { name: "Save work item" }).click();
  await expect(page.getByRole("row", { name: /Piling/ })).toHaveCount(1);
  const row = page.getByRole("row", { name: /Piling/ });
  await expect(row).toContainText("running ft");
  await row.getByRole("button", { name: "Piling" }).click();
  const details = page.getByRole("dialog", { name: "Piling" });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  for (const [date, quantity] of [[yesterday, "12.5"], [today, "7.5"]]) {
    await details.getByRole("button", { name: "Add entry" }).first().click();
    const entry = page.getByRole("dialog", { name: "Add Piling entry" });
    await entry.locator('input[type="date"]').fill(date);
    await entry.getByRole("spinbutton", { name: /Quantity executed/ }).fill(quantity);
    await entry.getByRole("button", { name: "Save entry" }).click();
  }
  await details.getByRole("button", { name: "Close" }).first().click();
  await setReportingPreset(page, "All time");
  await expect(page.getByRole("row", { name: /Piling/ })).toContainText("20");
  await page.reload();
  await expect(page.getByRole("row", { name: /Piling/ })).toContainText("20");
});
