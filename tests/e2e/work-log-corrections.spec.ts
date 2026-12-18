import { openWorkEntry } from "./helpers";
import { expect, test } from "@playwright/test";

test("Work Log keeps two destinations while Work Sheet retains pricing and item editing", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-activities");
  await expect(page.getByRole("link", { name: "Work Sheet", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Work Diary", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add work item" })).toHaveCount(0);
  await page.screenshot({ path: "/private/tmp/constat-work-log-overview.png", fullPage: true });

  await page.goto("/work-log");
  await expect(page.getByRole("button", { name: "Manage tracking metrics" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Work items", exact: true }).click();
  await page.getByRole("button", { name: "Add work item" }).first().click();
  const add = page.getByRole("dialog", { name: "Add work item" });
  await add.getByRole("textbox", { name: /Work item name/ }).fill("QA priced piling");
  await add.getByRole("combobox", { name: /Unit/ }).click();
  await add.getByRole("listbox", { name: /Unit/ }).getByRole("option", { name: "m³" }).click();
  await add.getByRole("spinbutton", { name: /Rate per m³/ }).fill("100");
  await add.getByRole("button", { name: "Add work item" }).click();
  await page.getByRole("tab", { name: "Entries", exact: true }).click();
  const form = await openWorkEntry(page, "QA priced piling");
  await form.getByRole("spinbutton", { name: /Quantity executed/ }).fill("2");
  await form.getByRole("button", { name: "Save entry" }).click();
  const entry = page.getByRole("button", { name: /View QA priced piling on/ });
  await entry.click();
  const details = page.getByRole("dialog", { name: /^QA priced piling ·/ });
  await expect(details).toContainText("₹100");
  await expect(details).toContainText("₹200");
  await details.getByRole("button", { name: "Close", exact: true }).first().click();

  await page.goto("/work-activities");
  const priced = page.getByRole("region", { name: "Work Sheet", exact: true }).getByRole("row", { name: /QA priced piling/ });
  await expect(priced).toContainText("₹200");
  await expect(page.getByRole("rowheader", { name: "Total value of work recorded", exact: true })).toBeVisible();
  await page.screenshot({ path: "/private/tmp/constat-work-sheet-pricing.png", fullPage: true });
  await page.reload();
  await expect(priced).toContainText("₹200");
  await page.goto("/work-log?tab=items");
  await page.getByRole("button", { name: "Edit QA priced piling" }).click();
  const edit = page.getByRole("dialog", { name: "Edit work item", exact: true });
  await expect(edit.getByRole("spinbutton", { name: /Rate per m³/ })).toHaveValue("100");
  await edit.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.getByRole("button", { name: "Expand Work Log" }).click();
  await page.goto("/custom-tracking");
  await expect(page.getByRole("link", { name: "Work Sheet" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Work Diary" }).first()).toBeVisible();
  await page.screenshot({ path: "/private/tmp/constat-tracking-setup-work-log.png", fullPage: true });
});
