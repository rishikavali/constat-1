import { expect, test } from "@playwright/test";

test("reporting period follows navigation, record filters, project changes and refresh", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/steel");
  await page.getByRole("combobox", { name: "Date range" }).selectOption("Custom");
  await page.getByRole("textbox", { name: "From date" }).fill("2 Oct 2026");
  await page.getByRole("textbox", { name: "From date" }).press("Tab");
  await expect(page.getByRole("textbox", { name: "From date" })).toHaveValue("2 Oct 2026");

  for (const path of ["/tracking-groups/Materials", "/tracking-groups/Machinery", "/tracking-groups/Site%20Operations"]) {
    await page.goto(path);
    await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom");
    await expect(page.getByRole("textbox", { name: "From date" })).toHaveValue("2 Oct 2026");
  }
  await page.goto("/attendance");
  await page.goto("/steel");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom");

  await page.goto("/tracking-groups/Materials");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom");
  await page.goto("/steel");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom");
  await page.getByRole("textbox", { name: "From date" }).fill("5 Oct 2026");
  await page.getByRole("textbox", { name: "From date" }).press("Tab");
  await page.getByRole("textbox", { name: "To date" }).fill("5 Oct 2026");
  await page.getByRole("textbox", { name: "To date" }).press("Tab");
  await expect(page.getByRole("textbox", { name: "To date" })).toHaveValue("5 Oct 2026");

  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: /^Site standing date range:/ })).toContainText("All time");

  await page.goto("/my-sites");
  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  const projectDialog = page.getByRole("dialog");
  await projectDialog.getByRole("textbox", { name: /^(Project|Site) name/ }).fill("Reporting Period Test");
  await projectDialog.getByRole("textbox", { name: /^Site location/ }).fill("Demo");
  await projectDialog.getByRole("button", { name: "Save record" }).click();
  await expect(projectDialog).toHaveCount(0);

  const project = page.getByRole("combobox", { name: "Current project" });
  const initialProject = await project.inputValue();
  const otherProject = await project.locator("option", { hasText: "Reporting Period Test" }).getAttribute("value");
  expect(otherProject).toBeTruthy();
  await project.selectOption(otherProject!);
  await page.goto("/steel");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom");
  await expect(page.getByRole("textbox", { name: "From date" })).toHaveValue("5 Oct 2026");
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom", { timeout: 20000 });
  await expect(page.getByRole("textbox", { name: "From date" })).toHaveValue("5 Oct 2026");

  await page.getByRole("combobox", { name: "Current project" }).selectOption(initialProject);
  await page.getByRole("combobox", { name: "Date range" }).selectOption("Today");
  await page.goto("/tracking-groups/Materials");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Today");
});

test("mobile period sheet keeps drafts until Apply across overview and record pages", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/steel");
  const trigger = page.locator(".mobile-reporting-trigger");
  await expect(trigger).toContainText("Today");
  await trigger.click();
  const sheet = page.getByRole("dialog", { name: "Date range" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("radio", { name: "30 days" }).check();
  await expect(trigger).toContainText("Today");
  await sheet.getByRole("button", { name: "Apply" }).click();
  await expect(trigger).toContainText("30 days");
  await trigger.click();
  await sheet.getByRole("radio", { name: "All time" }).check();
  await sheet.getByRole("button", { name: "Apply" }).click();
  await expect(trigger).toHaveText("All time");
  await expect(trigger).not.toContainText("All recorded dates");

  await trigger.click();
  await sheet.getByRole("radio", { name: "Custom" }).check();
  await sheet.getByLabel("From", { exact: true }).fill("2026-10-16");
  await sheet.getByLabel("To", { exact: true }).fill("2026-10-15");
  await sheet.getByRole("button", { name: "Apply" }).click();
  await expect(sheet.getByText("Choose 16 Oct 2026 or later.")).toBeVisible();
  await expect(trigger).toHaveText("All time");
  await sheet.getByLabel("To", { exact: true }).fill("2026-10-31");
  await sheet.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(trigger).toHaveText("All time");
  await trigger.click();
  await sheet.getByRole("radio", { name: "Custom" }).check();
  await sheet.getByLabel("From", { exact: true }).fill("2026-10-16");
  await sheet.getByLabel("To", { exact: true }).fill("2026-10-31");
  await sheet.getByRole("button", { name: "Apply" }).click();
  await expect(trigger).toContainText("Custom · 16 Oct – 31 Oct 2026");
  await page.goto("/tracking-groups/Materials");
  await expect(page.getByRole("button", { name: /^Date range:/ })).toContainText("Custom · 16 Oct – 31 Oct 2026");
  await page.reload();
  await expect(page.getByRole("button", { name: /^Date range:/ })).toContainText("Custom · 16 Oct – 31 Oct 2026");
  const layout = await page.evaluate(() => {
    const control = document.querySelector<HTMLElement>(".mobile-reporting-trigger")!;
    const rect = control.getBoundingClientRect();
    return { width: rect.width, height: rect.height, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  expect(layout.width).toBeGreaterThan(300);
  expect(layout.height).toBeGreaterThanOrEqual(52);
  expect(layout.overflow).toBe(false);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
