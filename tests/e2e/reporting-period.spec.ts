import { expect, test } from "@playwright/test";

test("reporting period follows navigation, record filters, project changes and refresh", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/my-sites");
  await page.getByRole("button", { name: "Add project", exact: true }).click();
  const projectDialog = page.getByRole("dialog");
  await projectDialog.getByLabel("Project name").fill("Reporting Period Test");
  await projectDialog.getByLabel("Site location").fill("Demo");
  await projectDialog.getByRole("button", { name: "Save record" }).click();
  await expect(projectDialog).toHaveCount(0);
  await page.goto("/dashboard");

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
  await page.goto("/dashboard");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom");

  await page.goto("/materials");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom");
  await page.goto("/steel");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom");
  await page.getByLabel("From date").fill("2026-10-05");
  await page.getByLabel("To date").fill("2026-10-05");
  await expect(page.getByLabel("To date")).toHaveValue("2026-10-05");

  await page.goto("/dashboard");
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("Custom");
  await expect(page.getByRole("textbox", { name: "From date" })).toHaveValue("5 Oct 2026");
  await expect(page.getByRole("textbox", { name: "To date" })).toHaveValue("5 Oct 2026");

  const project = page.getByRole("combobox", { name: "Current project" });
  const initialProject = await project.inputValue();
  const otherProject = await project.locator("option").nth(1).getAttribute("value");
  expect(otherProject).toBeTruthy();
  await project.selectOption(otherProject!);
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

test("390px toolbar shows complete 30-day selection and range in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/tracking-groups/Materials");
  for (const theme of ["light", "dark"]) {
    if (theme === "dark") {
      await page.getByRole("button", { name: "Appearance" }).click();
      await page.getByRole("radio", { name: "Dark" }).click();
    }
    await page.getByRole("combobox", { name: "Date range" }).selectOption("30 days");
    const geometry = await page.evaluate(() => {
      const select = document.querySelector<HTMLSelectElement>(".dashboard-date-filter select")!;
      const summary = document.querySelector<HTMLElement>(".date-period-summary")!;
      const details = document.querySelector<HTMLElement>(".date-filter-details")!;
      const s = select.getBoundingClientRect(), r = summary.getBoundingClientRect(), d = details.getBoundingClientRect();
      return { option: select.selectedOptions[0].text, selectorWidth: s.width,
        range: summary.textContent?.trim(), rangeWithinDetails: r.left >= d.left && r.right <= d.right,
        reflowed: r.top >= s.bottom, overflow: document.documentElement.scrollWidth > innerWidth };
    });
    expect(geometry.option).toBe("30 days");
    expect(geometry.selectorWidth).toBeGreaterThanOrEqual(108);
    expect(geometry.range).toMatch(/\d+ Oct 2026 – \d+ Oct 2026/);
    expect(geometry.rangeWithinDetails).toBe(true);
    expect(geometry.reflowed).toBe(true);
    expect(geometry.overflow).toBe(false);
  }
});
