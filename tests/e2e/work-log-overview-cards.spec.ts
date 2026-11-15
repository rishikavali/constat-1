import { expect, test } from "@playwright/test";

test("new work items use Work Sheet totals and records in the Work Log overview", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-activities");

  await page.getByRole("button", { name: "Actions for Work Log group" }).click();
  await page.getByRole("menuitem", { name: "Add work item" }).click();
  const workItem = page.getByRole("dialog", { name: "Add work item" });
  await workItem.getByRole("textbox", { name: "Description of work *" }).fill("Piling");
  await workItem.getByRole("combobox", { name: "Unit *" }).click();
  await workItem.getByRole("listbox", { name: "Unit *" }).getByRole("option", { name: "Add custom unit…" }).click();
  await workItem.getByRole("textbox", { name: "Custom unit *" }).fill("running ft");
  await workItem.getByRole("button", { name: "Save work item" }).click();

  const card = page.locator(".group-stat-card").filter({ has: page.getByRole("heading", { name: "Piling" }) });
  await expect(card).toBeVisible();
  await expect(card.locator("dl > div").first()).toHaveText(/Quantity executed\s*0 running ft/);
  await expect(card.locator("dl > div").last()).toHaveText(/Records\s*0/);
  await card.locator("a.group-stat-link").click();
  await expect(page.getByRole("heading", { name: "Piling", level: 1 })).toBeVisible();

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const firstDay = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  for (const [date, quantity] of [[firstDay, "12.5"], [today, "7.5"]]) {
    await page.getByRole("button", { name: "Add entry" }).first().click();
    const entry = page.getByRole("dialog", { name: "Add Piling entry" });
    await entry.locator('input[type="date"]').fill(date);
    await entry.getByRole("spinbutton", { name: "Quantity executed (running ft) *" }).fill(quantity);
    await entry.getByRole("button", { name: "Save entry" }).click();
  }

  await page.goto("/work-activities");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("All time");
  await expect(card.locator("dl > div").first()).toHaveText(/Quantity executed\s*20 running ft/);
  await expect(card.locator("dl > div").last()).toHaveText(/Records\s*2/);

  await page.getByRole("combobox", { name: "Date range" }).selectOption("Custom");
  const firstDateLabel = new Date(`${firstDay}T00:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC", day: "numeric", month: "short", year: "numeric",
  });
  await page.getByRole("textbox", { name: "From date" }).fill(firstDateLabel);
  await page.getByRole("textbox", { name: "From date" }).press("Tab");
  await page.getByRole("textbox", { name: "To date" }).fill(firstDateLabel);
  await page.getByRole("textbox", { name: "To date" }).press("Tab");
  await expect(card.locator("dl > div").first()).toHaveText(/Quantity executed\s*12\.5 running ft/);
  await expect(card.locator("dl > div").last()).toHaveText(/Records\s*1/);

  await page.reload();
  await expect(card.locator("dl > div").first()).toHaveText(/12\.5 running ft/);
  await card.locator("a.group-stat-link").click();
  await expect(page.getByRole("heading", { name: "Piling", level: 1 })).toBeVisible();
});
