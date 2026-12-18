import { openWorkEntry } from "./helpers";
import { expect, test } from "@playwright/test";

test("Work Sheet item dialog edits and removes only the selected entry", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-log");
  await page.getByRole("tab", { name: "Work items", exact: true }).click();
  await page.getByRole("button", { name: "Add work item" }).first().click();
  const add = page.getByRole("dialog", { name: "Add work item" });
  await add.getByRole("textbox", { name: /Work item name/ }).fill("QA edit check");
  await add.getByRole("combobox", { name: /Unit/ }).click();
  await add.getByRole("listbox", { name: /Unit/ }).getByRole("option", { name: "m³" }).click();
  await add.getByRole("button", { name: "Add work item" }).click();
  await page.getByRole("tab", { name: "Entries", exact: true }).click();
  for (const quantity of ["3", "7"]) {
    const form = await openWorkEntry(page, "QA edit check");
    await form.getByRole("spinbutton", { name: /Quantity executed/ }).fill(quantity);
    await form.getByRole("button", { name: "Save entry" }).click();
  }
  const row = (quantity: string) => page.getByRole("row").filter({
    has: page.getByRole("button", { name: /View QA edit check on/ }),
  }).filter({ has: page.getByRole("cell", { name: quantity, exact: true }) });
  await row("3").getByRole("button", { name: /View QA edit check on/ }).click();
  const detail = page.getByRole("dialog", { name: /^QA edit check ·/ });
  await detail.getByRole("button", { name: "Edit record" }).click();
  const edit = page.getByRole("dialog", { name: "Edit QA edit check entry" });
  await edit.getByRole("spinbutton", { name: /Quantity executed/ }).fill("5");
  await edit.getByRole("button", { name: "Save entry" }).click();
  await expect(row("5")).toHaveCount(1);
  await page.reload();
  await row("5").getByRole("button", { name: /View QA edit check on/ }).click();
  await expect(detail).toContainText("5 m³");
  await detail.getByRole("button", { name: "Delete record" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete record" }).click();
  await expect(row("5")).toHaveCount(0);
  await expect(row("7")).toHaveCount(1);
  await page.reload();
  await expect(row("5")).toHaveCount(0);
  await expect(row("7")).toHaveCount(1);
});

test("Work Sheet record actions stay within the mobile details dialog", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/work-log?period=All+time");
  await page.getByRole("button", { name: /View Earth Work on/ }).first().press("Enter");
  const details = page.getByRole("dialog", { name: /^Earth Work ·/ });
  for (const action of ["Edit record", "Delete record"]) {
    const button = details.getByRole("button", { name: action, exact: true });
    await expect(button).toBeVisible();
    const bounds = (await button.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  }
  const remove = details.getByRole("button", { name: "Delete record", exact: true });
  await remove.press("Enter");
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(details).toBeVisible();
  await expect(remove).toBeFocused();
});
