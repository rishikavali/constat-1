import { openWorkEntry, setReportingPreset } from "./helpers";
import { expect, test } from "@playwright/test";
import { displayDate, shiftDay, today } from "../../src/lib/format";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("On site choices still save, while older Site standing choices redirect and no longer hide totals", async ({ page }) => {
  const settings = "/dashboard/totals?section=daily";
  const onSite = page.locator(".dashboard-daily-report--overview");
  const standing = page.locator("#site-standing");
  const dailyPresent = onSite.getByText("Employees present", { exact: true });
  const standingPresent = standing.getByRole("link", { name: "Employees present" });
  await page.goto(settings);
  const choice = page.getByRole("checkbox", { name: /^Employees present\b/ });
  await expect(choice).toBeChecked();
  await choice.uncheck();
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(dailyPresent).toBeVisible();
  await page.goto(settings);
  await expect(choice).toBeChecked();
  await choice.uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard#today-on-site-title$/);
  await expect(dailyPresent).toHaveCount(0);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith("constat.dashboard-totals.v2:demo:"));
    if (!key) throw new Error("Expected a saved Dashboard preference");
    const preference = JSON.parse(localStorage.getItem(key)!);
    preference.standingOffered = ["workforce:present", "operations:equipment"];
    preference.standingSelected = ["operations:equipment"];
    localStorage.setItem(key, JSON.stringify(preference));
  });
  for (const legacyUrl of ["/dashboard/totals?section=standing", "/dashboard/totals"]) {
    await page.goto(legacyUrl);
    await expect(page).toHaveURL(/\/dashboard#site-standing$/);
    await expect(standingPresent).toBeVisible();
    await expect(standing.getByText("Other selected totals")).toHaveCount(0);
    await expect(dailyPresent).toHaveCount(0);
  }
  await page.goto(settings);
  await expect(choice).not.toBeChecked();
});

test("Work Sheet totals dated entries and recalculates after a correction and removal", async ({ page }) => {
  await page.goto("/work-log?tab=items");
  await expect(page.getByRole("button", { name: "Edit Earth Work", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add work item" }).click();
  const itemForm = page.getByRole("dialog", { name: "Add work item" });
  await itemForm.getByRole("textbox", { name: /Work item name/ }).fill("Cast pier cap");
  await itemForm.getByRole("combobox", { name: /^Unit/ }).selectOption("m³");
  await itemForm.getByRole("button", { name: "Add work item" }).click();
  await expect(page.getByRole("button", { name: "Edit Cast pier cap", exact: true })).toHaveCount(1);
  await page.getByRole("tab", { name: "Entries", exact: true }).click();
  const earlier = shiftDay(today(), -8);
  for (const [date, quantity] of [[earlier, "3"], [today(), "5"]]) {
    const form = await openWorkEntry(page, "Cast pier cap");
    await form.locator('input[type="date"]').fill(date);
    await form.getByRole("spinbutton", { name: /Quantity executed/ }).fill(quantity);
    await form.getByRole("button", { name: "Save entry" }).click();
    await expect(form).toBeHidden();
  }
  await page.goto("/work-activities?period=All+time");
  const total = page.getByRole("region", { name: "Work Sheet", exact: true }).getByRole("row", { name: /Cast pier cap/ });
  await expect(total).toContainText(/8\s*m³/);
  await page.reload();
  await expect(total).toContainText(/8\s*m³/);
  await setReportingPreset(page, "7 days");
  await expect(total).toContainText(/5\s*m³/);
  await setReportingPreset(page, "All time");
  await total.getByRole("link", { name: "Cast pier cap", exact: true }).click();
  const latest = page.getByRole("button", { name: `View Cast pier cap on ${displayDate(today())}`, exact: true });
  await expect(page.getByRole("button", { name: /^View Cast pier cap on/ })).toHaveCount(2);
  await latest.click();
  const details = page.getByRole("dialog", { name: /^Cast pier cap ·/ });
  await expect(details).toContainText("5 m³");
  await details.getByRole("button", { name: "Edit record" }).click();
  const correction = page.getByRole("dialog", { name: "Edit Cast pier cap entry" });
  await correction.getByRole("spinbutton", { name: /Quantity executed/ }).fill("6");
  await correction.getByRole("button", { name: "Save entry" }).click();
  await expect(correction).toBeHidden();
  await page.goto("/work-activities?period=All+time");
  await expect(total).toContainText(/9\s*m³/);
  await total.getByRole("link", { name: "Cast pier cap", exact: true }).click();
  await latest.click();
  await details.getByRole("button", { name: "Delete record" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete record" }).click();
  await expect(latest).toHaveCount(0);
  await page.goto("/work-activities?period=All+time");
  await expect(total).toContainText(/3\s*m³/);
});

test("Daily Work Notes shows an existing day instead of saving a duplicate", async ({ page }) => {
  await page.goto("/daily-work-notes");
  await page.getByRole("button", { name: "Add daily note" }).click();
  const form = page.getByRole("dialog", { name: "Add Work Diary" });
  await form.locator('input[type="date"]').fill(shiftDay(today(), -1));
  await form.getByRole("textbox", { name: "Work 1 *" }).fill("Completed shuttering");
  await form.getByRole("button", { name: "Add work line" }).click();
  await form.getByRole("textbox", { name: "Work 2 *" }).fill("Continued reinforcement fixing");
  await form.getByRole("button", { name: "Save record" }).click();
  await expect(form).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Add daily note" }).click();
  await page.getByRole("dialog", { name: "Add Work Diary" }).locator('input[type="date"]').fill(shiftDay(today(), -1));
  await expect(page.getByText(/daily note already exists/i)).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Save record" })).toBeDisabled();
  await page.getByRole("button", { name: "View existing entry" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard changes" }).click();
  await expect(page.getByRole("dialog")).toContainText("Continued reinforcement fixing");
});

test("the new record routes honour Dark after navigation and refresh", async ({ page }) => {
  await page.goto("/work-log");
  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/daily-work-notes");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
