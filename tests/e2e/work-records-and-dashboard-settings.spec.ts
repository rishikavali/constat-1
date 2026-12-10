import { setReportingPreset } from "./helpers";
import { expect, test } from "@playwright/test";
import { shiftDay, today } from "../../src/lib/format";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("On site choices still save, while older Site standing choices redirect and no longer hide totals", async ({ page }) => {
  const settings = "/dashboard/totals?section=daily";
  const onSite = page.getByRole("region", { name: "On site", exact: true });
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

test("Work Sheet creates one metric and totals dated entries without a period limit", async ({ page }) => {
  await page.goto("/work-log");
  await expect(page.getByRole("link", { name: "Earth Work" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Add work item" }).click();
  const itemForm = page.getByRole("dialog", { name: "Add work item" });
  await itemForm.getByRole("textbox", { name: "Description of work *" }).fill("Cast pier cap");
  await itemForm.getByRole("combobox", { name: "Unit *" }).selectOption("m³");
  await itemForm.getByRole("button", { name: "Save work item" }).click();
  await expect(page.getByRole("row", { name: /Cast pier cap/ })).toBeVisible();
  await page.getByRole("link", { name: "Cast pier cap" }).first().click();
  for (const [date, quantity] of [["2026-10-01", "3"], ["2026-11-08", "5"]]) {
    await page.getByRole("button", { name: "Add entry" }).first().click();
    const form = page.getByRole("dialog", { name: "Add Cast pier cap entry" });
    await form.locator('input[type="date"]').fill(date);
    await form.getByRole("spinbutton", { name: "Quantity executed (m³) *" }).fill(quantity);
    await form.getByRole("button", { name: "Save entry" }).click();
  }
  await page.goto("/work-log");
  await page.reload();
  await expect(page.getByRole("row", { name: /Cast pier cap.*8 m³/ })).toBeVisible();
  await page.getByRole("link", { name: "Cast pier cap" }).first().click();
  await setReportingPreset(page, "All time");
  await page.getByRole("button", { name: /View Cast pier cap/ }).first().click();
  await expect(page.getByRole("dialog")).toContainText("m³");
  await page.getByRole("button", { name: "Close" }).last().click();
  await page.getByRole("button", { name: /Actions for Cast pier cap/ }).first().click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const correction = page.getByRole("dialog", { name: "Edit Cast pier cap entry" });
  await correction.getByRole("spinbutton", { name: "Quantity executed (m³) *" }).fill("6");
  await correction.getByRole("button", { name: "Save entry" }).click();
  await page.goto("/work-log");
  await expect(page.getByRole("row", { name: /Cast pier cap.*9 m³/ })).toBeVisible();
  await page.getByRole("link", { name: "Cast pier cap" }).first().click();
  await page.getByRole("button", { name: /Actions for Cast pier cap/ }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog", { name: "Remove entry" }).getByRole("button", { name: "Remove entry" }).click();
  await page.goto("/work-log");
  await expect(page.getByRole("row", { name: /Cast pier cap.*3 m³/ })).toBeVisible();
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
