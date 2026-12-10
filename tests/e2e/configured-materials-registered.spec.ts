import { expect, test } from "@playwright/test";
import { createLocalOwnerFixture } from "./local-owner-fixture";

test("a new site adds its first material during setup and shows it in both inventories", async ({ page }, info) => {
  const { admin, siteId } = await createLocalOwnerFixture(page, "Configured materials QA", undefined, false);
  const project = await admin.from("projects").select("legacy_material_defaults").eq("id", siteId).single();
  expect(project.data?.legacy_material_defaults).toBe(false);

  const inventory = page.getByRole("region", { name: "Material inventory", exact: true });
  await expect(inventory.getByText("No materials configured.")).toBeVisible();
  await expect(inventory.getByRole("table")).toHaveCount(0);
  const checklist = page.getByRole("region", { name: "Set up this site" });
  await checklist.getByRole("button", { name: "Add items" }).click();
  await page.getByRole("menuitem", { name: "Materials" }).click();
  await expect(page).toHaveURL(/\/tracking-groups\/Materials\?/);
  await expect(page.getByRole("heading", { name: "No materials configured" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("materials-empty.png"), fullPage: true });

  await page.getByRole("button", { name: "Add material", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add material" });
  await dialog.getByRole("textbox", { name: /Material name/ }).fill("25mm Steel");
  await dialog.getByRole("combobox").click();
  await page.getByRole("listbox").getByRole("option", { name: "Add custom unit…" }).click();
  await dialog.getByRole("textbox", { name: /Custom unit/ }).fill("rods");
  await dialog.getByRole("button", { name: "Add material", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const material = page.getByRole("region", { name: "25mm Steel", exact: true });
  await expect(material).toContainText("0 rods");
  await expect(page.locator(".materials-overview .group-stat-card")).toHaveCount(1);
  const register = await material.getByRole("link", { name: "25mm Steel" }).getAttribute("href");
  expect(register).toContain("/custom-tracking/");
  await page.screenshot({ path: info.outputPath("materials-configured.png"), fullPage: true });

  await page.goto("/dashboard");
  const rows = inventory.getByRole("row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("25mm Steel");
  await expect(rows.nth(1)).toContainText("rods");
  const dashboardRegister = await rows.nth(1).getByRole("link", { name: "25mm Steel" }).getAttribute("href");
  const pathname = (href: string | null) => new URL(href!, page.url()).pathname;
  expect(pathname(dashboardRegister)).toBe(pathname(register));
  await inventory.screenshot({ path: info.outputPath("dashboard-material-inventory.png") });

  await checklist.getByRole("button", { name: "Add items" }).click();
  await expect(page.getByRole("menuitem", { name: "Materials", exact: true })).toHaveCount(0);
});
