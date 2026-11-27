import { expect, test } from "@playwright/test";

test("simple metric access supports customization, save, reopen and discard", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/users");
  await page.getByRole("tab", { name: "Employees" }).click();
  const open = page.getByRole("button", { name: "Tracking access", exact: true });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Tracking access", exact: true });
  await expect(dialog.getByText("Saved access", { exact: true })).toHaveCount(0);
  await expect(dialog.getByText(/grants belong to hidden/)).toHaveCount(0);
  await dialog.getByRole("button", { name: /Work Log.*metrics/ }).click();
  const workGroup = dialog.locator(".tracking-access-group").filter({ has: page.getByRole("combobox", { name: "Work Sheet access", exact: true }) });
  await expect(workGroup.locator(".tracking-access-metric > .tracking-access-level > span")).toHaveText(["Work Sheet", "Work Diary"]);
  await dialog.getByRole("button", { name: /Workforce.*metrics/ }).click();
  await dialog.getByRole("combobox", { name: "Employees access", exact: true }).selectOption("none");
  await dialog.getByRole("button", { name: "Customize Employees access", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Technical Employees access", exact: true }).selectOption("view");
  await expect(dialog.getByRole("combobox", { name: "Employees access", exact: true })).toHaveValue("custom");
  await dialog.getByRole("combobox", { name: "Daily Attendance access", exact: true }).selectOption("edit");
  await expect(dialog.getByText("Unsaved changes", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Save tracking access", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await open.click();
  await dialog.getByRole("button", { name: /Workforce.*metrics/ }).click();
  await expect(dialog.getByRole("combobox", { name: "Employees access", exact: true })).toHaveValue("custom");
  await expect(dialog.getByRole("combobox", { name: "Daily Attendance access", exact: true })).toHaveValue("edit");
  await dialog.getByRole("combobox", { name: "Daily Attendance access", exact: true }).selectOption("view");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Discard changes", exact: true }).click();
  await open.click();
  await dialog.getByRole("button", { name: /Workforce.*metrics/ }).click();
  await expect(dialog.getByRole("combobox", { name: "Daily Attendance access", exact: true })).toHaveValue("edit");
});

test("saving tracking access keeps the dialog actions reachable on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const databaseKey = "constat.database.v1";
    const accountsKey = "constat.accounts.v1";
    const database = JSON.parse(localStorage.getItem(databaseKey)!);
    const accounts = JSON.parse(localStorage.getItem(accountsKey)!);
    const first = database.projects[0];
    const assignment = accounts.memberships.find((item: { projectId: string; userId: string }) =>
      item.projectId === first.id && item.userId === "user-demo-employee");
    if (!assignment) throw new Error("The demo employee needs an initial assignment.");
    const secondSiteId = "tracking-access-second-site";
    database.projects.push({ ...first, id: secondSiteId, name: "Second QA site" });
    accounts.memberships.push({ ...assignment, id: "tracking-access-second-assignment", projectId: secondSiteId });
    localStorage.setItem(databaseKey, JSON.stringify(database));
    localStorage.setItem(accountsKey, JSON.stringify(accounts));
  });
  await page.goto("/users");
  await page.getByRole("tab", { name: "Employees" }).click();
  const trigger = page.getByRole("button", { name: "Tracking access", exact: true });
  const dialog = page.getByRole("dialog", { name: "Tracking access", exact: true });
  const save = dialog.getByRole("button", { name: "Save tracking access", exact: true });
  const changeAttendance = async () => {
    await dialog.getByRole("button", { name: /Workforce.*metrics/ }).click();
    const level = dialog.getByRole("combobox", { name: "Daily Attendance access", exact: true });
    await level.selectOption(await level.inputValue() === "view" ? "edit" : "view");
  };

  await trigger.click();
  await changeAttendance();
  await save.click();
  await expect(dialog).toBeHidden();
  const toast = page.getByText("Tracking access saved.", { exact: true });
  await expect(toast).toBeVisible();

  await trigger.click();
  await expect(toast).toBeHidden();
  await changeAttendance();
  const site = dialog.getByRole("combobox", { name: "Site", exact: true });
  await site.press("Enter");
  await page.getByRole("listbox", { name: "Site", exact: true }).getByRole("option", { name: "Second QA site" }).click();
  await page.getByRole("button", { name: "Save and switch", exact: true }).click();
  await expect(site).toHaveValue("tracking-access-second-site");
  await expect(dialog.getByText("Previous site saved.", { exact: true })).toBeVisible();
  await expect(toast).toBeHidden();
  for (const control of [dialog.getByRole("button", { name: "Cancel", exact: true }), save]) {
    await expect(control).toBeInViewport();
    expect(await control.evaluate(button => {
      const rect = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
  }
});
