import { expect, test } from "@playwright/test";

test("Machines directory keeps management in details and remains readable on phones", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/machinery");

  await expect(page.getByRole("heading", { name: "Machines", exact: true })).toBeVisible();
  await expect(page.locator(".desktop-breadcrumb")).toContainText(["Workspace", "Machinery", "Machines"]);
  await expect(page.getByRole("combobox", { name: "Filter type" })).toHaveCount(0);
  await expect(page.locator(".machinery-records-table thead tr th")).toHaveText([
    "Machine", "Identification", "Meter unit", "Status", "",
  ]);
  await expect(page.locator(".machinery-records-table tbody strong")).toHaveCount(0);
  await expect(page.locator(".machinery-records-table tbody .machine-status-badge > span").first()).toBeHidden();
  await expect(page.locator(".machinery-records-table tbody tr").first().getByRole("button", { name: /^View / })).toBeVisible();
  await expect(page.locator(".machinery-records-table tbody tr").first().getByRole("button", { name: /^Actions for / })).toHaveCount(0);

  const longName = "Long named hydraulic excavator used for the north pier foundation";
  await page.getByRole("button", { name: "Add machine" }).click();
  const add = page.getByRole("dialog", { name: "Add Machine" });
  await add.getByLabel("Machine name").fill(longName);
  await add.getByLabel("Machine type").fill("Excavator");
  await add.getByLabel("Registration / identification").fill("QA-EX-42");
  await add.getByLabel("Meter unit").selectOption("Hours");
  await add.getByRole("button", { name: "Save record" }).click();
  await expect(add).toHaveCount(0);
  await page.reload();
  const row = page.locator(".machinery-records-table tbody tr").filter({ hasText: longName });
  await expect(row).toContainText("QA-EX-42");
  await expect(row).toContainText("Hours");
  await expect(page.locator(".machines-page .table-external-pagination")).toContainText("machines");
  await expect(page.locator(".machinery-records-table .pagination")).toHaveCount(0);
  await page.getByRole("button", { name: "Expand Machinery" }).click();
  await expect(page.getByRole("link", { name: "Machines", exact: true })).toHaveAttribute("aria-current", "page");
  await expect.poll(() => page.getByRole("link", { name: "Machines", exact: true }).evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(0, 0, 0)");
  await expect.poll(() => page.getByRole("link", { name: "Machines", exact: true }).evaluate((element) => getComputedStyle(element.closest(".nav-group-content")!).opacity)).toBe("1");
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-desktop.png", fullPage: true });

  await row.getByRole("button", { name: `View ${longName}` }).click();
  const details = page.getByRole("dialog", { name: "Record details" });
  await expect(details).toContainText("QA-EX-42");
  await expect(details.getByRole("button", { name: "Edit machine" })).toBeVisible();
  await details.getByRole("button", { name: "Edit machine" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Machine" });
  await edit.getByLabel("Registration / identification").fill("QA-EX-43");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await page.reload();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toContainText("QA-EX-43");

  await page.getByPlaceholder("Search machines…").fill("no-such-machine");
  await expect(page.getByText("No matching records")).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(page.locator(".machinery-records-table tbody tr").filter({ hasText: longName })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator(".compact-record-card").filter({ hasText: longName }).getByRole("button", { name: `View ${longName}` })).toBeVisible();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Expand Machinery" }).click();
  await expect(page.getByRole("link", { name: "Machines", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Close navigation" }).click();
  await expect(page.getByRole("dialog", { name: "Navigation menu" })).toHaveCount(0);
  await expect.poll(() => page.locator("#workspace-sidebar").evaluate((element) => getComputedStyle(element).visibility)).toBe("hidden");
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-mobile.png", fullPage: true });

  await page.evaluate(() => localStorage.setItem("constat.appearance.v1", "dark"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-mobile-dark.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: "/private/tmp/constat-machines-directory-desktop-dark.png", fullPage: true });
});
