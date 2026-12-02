import { expect, test } from "@playwright/test";

test("work-item Add and Edit reject negatives but save zero and positive decimals", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-log");
  await page.getByRole("button", { name: "Add work item" }).click();
  const setup = page.getByRole("dialog", { name: "Add work item" });
  await setup.getByRole("textbox", { name: "Description of work *" }).fill("Quantity QA");
  await setup.getByRole("combobox", { name: "Unit *" }).click();
  await setup.getByRole("listbox", { name: "Unit *" }).getByRole("option", { name: "m³" }).click();
  await setup.getByRole("button", { name: "Save work item" }).click();
  await page.getByRole("table").getByRole("link", { name: "Quantity QA" }).click();

  await page.getByRole("button", { name: "Add entry" }).first().click();
  const add = page.getByRole("dialog", { name: "Add Quantity QA entry" });
  const addQuantity = add.getByRole("spinbutton", { name: "Quantity executed (m³) *" });
  await expect(addQuantity).toHaveAttribute("min", "0");
  await addQuantity.fill("-6");
  await expect(add.getByText("Quantity executed must be 0 or greater")).toBeVisible();
  await add.getByRole("button", { name: "Save entry" }).click();
  await expect(add).toBeVisible();
  await expect(add.getByText("Quantity executed must be 0 or greater")).toBeVisible();
  await addQuantity.fill("0");
  await add.getByRole("button", { name: "Save entry" }).click();
  await expect(add).toBeHidden();
  await expect(page.locator(".work-records-table")).toContainText("0 m³");

  const editEntry = async () => {
    await page.getByRole("button", { name: /Actions for Quantity QA/ }).first().click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    return page.getByRole("dialog", { name: "Edit Quantity QA entry" });
  };
  const edit = await editEntry();
  const editQuantity = edit.getByRole("spinbutton", { name: "Quantity executed (m³) *" });
  await expect(editQuantity).toHaveAttribute("min", "0");
  await editQuantity.fill("-6");
  await expect(edit.getByText("Quantity executed must be 0 or greater")).toBeVisible();
  await edit.getByRole("button", { name: "Save entry" }).click();
  await expect(edit).toBeVisible();
  await edit.getByRole("button", { name: "Cancel" }).click();
  await page.goto("/work-log");
  await expect(page.getByRole("table").getByRole("row", { name: /Quantity QA 0 m³/ })).toBeVisible();

  await page.getByRole("table").getByRole("link", { name: "Quantity QA" }).click();
  const corrected = await editEntry();
  await corrected.getByRole("spinbutton", { name: "Quantity executed (m³) *" }).fill("0.25");
  await corrected.getByRole("button", { name: "Save entry" }).click();
  await page.reload();
  await expect(page.locator(".work-records-table")).toContainText("0.25 m³");
  await page.goto("/work-log");
  await expect(page.getByRole("table").getByRole("row", { name: /Quantity QA 0.25 m³/ })).toBeVisible();
});
