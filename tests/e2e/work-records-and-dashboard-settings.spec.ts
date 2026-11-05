import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("Dashboard totals use a saved settings page and Cancel discards a draft", async ({ page }) => {
  await page.getByRole("link", { name: "Customize dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard\/totals$/);
  const choice = page.getByRole("checkbox").first();
  await expect(choice).toBeChecked();
  await choice.uncheck();
  await page.getByRole("link", { name: "Cancel" }).click();
  await page.getByRole("link", { name: "Customize dashboard" }).click();
  await expect(page.getByRole("checkbox").first()).toBeChecked();
  await page.getByRole("checkbox").first().uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.reload();
  await page.getByRole("link", { name: "Customize dashboard" }).click();
  await expect(page.getByRole("checkbox").first()).not.toBeChecked();
});

test("Work Log saves distinct work rows with their original units and permits View/Edit", async ({ page }) => {
  await page.goto("/work-log");
  await page.getByRole("button", { name: "Add work entry" }).click();
  const form = page.getByRole("dialog", { name: "Add Work Log" });
  await form.getByRole("textbox", { name: "Description of work *" }).fill("Cast pier cap");
  await form.getByRole("textbox", { name: "Unit *" }).fill("m³");
  await form.getByRole("spinbutton", { name: "Quantity executed *" }).fill("12.3456789");
  await form.getByRole("button", { name: "Add another work item" }).click();
  const second = form.getByRole("group", { name: "Work item 2" });
  await second.getByRole("textbox", { name: "Description of work *" }).fill("Install reinforcement");
  await second.getByRole("textbox", { name: "Unit *" }).fill("tonnes");
  await second.getByRole("spinbutton", { name: "Quantity executed *" }).fill("0.025");
  await form.getByRole("button", { name: "Save record" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "Cast pier cap" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Install reinforcement" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /View Work Log/ }).first().click();
  await expect(page.getByRole("dialog")).toContainText("tonnes");
  await page.getByRole("button", { name: "Close" }).last().click();
  await page.getByRole("button", { name: /Actions for Work Log/ }).first().click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(page.getByRole("dialog", { name: "Edit Work Log" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
});

test("Daily Work Notes shows an existing day instead of saving a duplicate", async ({ page }) => {
  await page.goto("/daily-work-notes");
  await page.getByRole("button", { name: "Add daily note" }).click();
  const form = page.getByRole("dialog", { name: "Add Daily Work Notes" });
  await form.getByRole("textbox", { name: "Work 1 *" }).fill("Completed shuttering");
  await form.getByRole("button", { name: "Add work line" }).click();
  await form.getByRole("textbox", { name: "Work 2 *" }).fill("Continued reinforcement fixing");
  await form.getByRole("button", { name: "Save record" }).click();
  await expect(form).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Add daily note" }).click();
  await expect(page.getByText(/daily note already exists/i)).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Save record" })).toBeDisabled();
  await page.getByRole("button", { name: "View existing entry" }).click();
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
