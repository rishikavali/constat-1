import { expect, test } from "@playwright/test";
import { openWorkEntry } from "./helpers";

test("work-item Add and Edit reject negatives but save zero and positive decimals", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-log");
  await page.getByRole("tab", { name: "Work items", exact: true }).click();
  await page.getByRole("button", { name: "Add work item" }).click();
  const setup = page.getByRole("dialog", { name: "Add work item" });
  await setup.getByRole("textbox", { name: /Work item name/ }).fill("Quantity QA");
  await setup.getByRole("combobox", { name: /^Unit/ }).click();
  await setup.getByRole("listbox", { name: /^Unit/ }).getByRole("option", { name: "m³" }).click();
  await setup.getByRole("button", { name: "Add work item" }).click();
  await page.getByRole("tab", { name: "Entries", exact: true }).click();

  const add = await openWorkEntry(page, "Quantity QA");
  const addQuantity = add.getByRole("spinbutton", { name: /Quantity executed/ });
  await addQuantity.fill("-6");
  await expect(add.getByText("Quantity executed must be 0 or greater")).toBeVisible();
  await expect(add.getByRole("button", { name: "Save entry" })).toBeDisabled();
  await addQuantity.press("Enter");
  await expect(add).toBeVisible();
  await expect(add.getByText("Quantity executed must be 0 or greater")).toBeVisible();
  await addQuantity.fill("0");
  await add.getByRole("button", { name: "Save entry" }).click();
  await expect(add).toBeHidden();
  await expect(page.getByRole("table").getByRole("row", { name: /Quantity QA 0 m³/ })).toBeVisible();

  const editEntry = async () => {
    await page.getByRole("button", { name: /View Quantity QA on/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Edit record" }).click();
    return page.getByRole("dialog", { name: "Edit Quantity QA entry" });
  };
  const edit = await editEntry();
  const editQuantity = edit.getByRole("spinbutton", { name: /Quantity executed/ });
  await editQuantity.fill("-6");
  await expect(edit.getByText("Quantity executed must be 0 or greater")).toBeVisible();
  await edit.getByRole("button", { name: "Save entry" }).click();
  await expect(edit).toBeVisible();
  await edit.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("alertdialog", { name: "Unsaved changes" }).getByRole("button", { name: "Discard changes" }).click();
  await page.goto("/work-log");
  await expect(page.getByRole("table").getByRole("row", { name: /Quantity QA 0 m³/ })).toBeVisible();

  const corrected = await editEntry();
  await corrected.getByRole("spinbutton", { name: /Quantity executed/ }).fill("0.25");
  await corrected.getByRole("button", { name: "Save entry" }).click();
  await page.reload();
  await expect(page.getByRole("table").getByRole("row", { name: /Quantity QA 0.25 m³/ })).toBeVisible();
  await page.goto("/work-log");
  await expect(page.getByRole("table").getByRole("row", { name: /Quantity QA 0.25 m³/ })).toBeVisible();
});
