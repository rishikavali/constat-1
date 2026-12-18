import { expect, test } from "@playwright/test";
import { reportingDateTrigger, setReportingPreset } from "./helpers";

test("the applied reporting period follows navigation, site changes and refresh", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/steel");
  const trigger = reportingDateTrigger(page);
  const sheet = (await setReportingPreset(page, "Custom"))!;
  await sheet.getByLabel("From", { exact: true }).fill("2 Oct 2026");
  await sheet.getByLabel("To", { exact: true }).fill("5 Oct 2026");
  await sheet.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(trigger).toContainText("2–5 Oct 2026");

  for (const path of ["/tracking-groups/Materials", "/tracking-groups/Machinery", "/tracking-groups/Site%20Operations", "/attendance", "/steel"]) {
    await page.goto(path);
    await expect(trigger).toHaveAccessibleName(/Custom, 2 Oct 2026 – 5 Oct 2026/);
  }

  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: /^Site standing date range:/ })).toContainText("All time");
  await page.goto("/my-sites");
  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  const siteDialog = page.getByRole("dialog");
  await siteDialog.getByRole("textbox", { name: /^(Project|Site) name/ }).fill("Reporting Period Test");
  await siteDialog.getByRole("textbox", { name: /^Site location/ }).fill("Demo");
  await siteDialog.getByRole("button", { name: "Save record" }).click();
  await expect(siteDialog).toHaveCount(0);
  const project = page.getByRole("banner").getByRole("combobox", { name: "Current project" });
  const initialProject = await project.inputValue();
  const otherProject = await project.locator("option", { hasText: "Reporting Period Test" }).getAttribute("value");
  expect(otherProject).toBeTruthy();
  await project.selectOption(otherProject!);

  await page.goto("/diesel");
  await expect(trigger).toContainText("2–5 Oct 2026");
  await page.reload();
  await expect(trigger).toContainText("2–5 Oct 2026");
  await setReportingPreset(page, "Custom");
  await expect(sheet.getByLabel("From", { exact: true })).toHaveValue("2 Oct 2026");
  await expect(sheet.getByLabel("To", { exact: true })).toHaveValue("5 Oct 2026");
  await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
  await project.selectOption(initialProject);

  await setReportingPreset(page, "7 days");
  await page.goto("/tracking-groups/Materials");
  await expect(reportingDateTrigger(page)).toHaveText("7 days");
});
