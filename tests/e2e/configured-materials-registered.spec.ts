import { expect, test } from "@playwright/test";
import { reportingDateTrigger, setReportingPreset } from "./helpers";
import { createLocalOwnerFixture, seedLocalLegacyStartDate } from "./local-owner-fixture";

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

test("Materials search filters the selected site's cards and keeps the toolbar aligned", async ({ page }, info) => {
  const { admin, organizationId, ownerId, siteId } = await createLocalOwnerFixture(page, "Materials search QA");
  await expect(page.getByRole("heading", { name: "On site", exact: true })).toBeVisible();
  const { data: secondSite, error } = await admin.from("projects").insert({
    organization_id: organizationId, name: "Empty materials site", site_name: "Empty materials site",
    location: "Disposable local", requires_payment: false, created_by: ownerId,
  }).select("id").single();
  expect(error).toBeNull();
  seedLocalLegacyStartDate(secondSite!.id);

  await page.goto("/tracking-groups/Materials?period=All+time");
  const projectPicker = page.getByRole("combobox", { name: "Current project" });
  await expect(projectPicker).toHaveValue(siteId);
  const search = page.getByRole("searchbox", { name: "Search materials" });
  const add = page.getByRole("button", { name: "Add material", exact: true });
  const grid = page.locator(".materials-overview");
  const headings = grid.getByRole("heading", { level: 2 });
  await add.click();
  const dialog = page.getByRole("dialog", { name: "Add material" });
  await dialog.getByRole("textbox", { name: /Material name/ }).fill("25mm Steel");
  await dialog.getByRole("combobox").click();
  await dialog.getByRole("listbox").getByRole("option", { name: "tonnes", exact: true }).click();
  await dialog.getByRole("button", { name: "Add material", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(headings).toHaveCount(5);

  await search.fill("sTeEl");
  await expect(headings).toHaveText(["Steel", "25mm Steel"]);
  await setReportingPreset(page, "Today");
  await expect(reportingDateTrigger(page)).toContainText("Today");
  await expect(search).toHaveValue("sTeEl");
  await expect(headings).toHaveText(["Steel", "25mm Steel"]);
  await search.fill("unmatched material");
  await expect(grid.getByRole("status")).toHaveText("No materials match your search");
  await expect(headings).toHaveCount(0);
  await search.clear();
  await expect(headings).toHaveCount(5);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const searchBox = (await search.locator("..").boundingBox())!;
    const addBox = (await add.boundingBox())!;
    const gridBox = (await grid.boundingBox())!;
    expect(Math.abs(searchBox.height - addBox.height)).toBeLessThan(1);
    expect(Math.abs(searchBox.y - addBox.y)).toBeLessThan(1);
    expect(Math.abs(searchBox.x - gridBox.x)).toBeLessThan(1);
    expect(Math.abs(addBox.x + addBox.width - gridBox.x - gridBox.width)).toBeLessThan(1);
    await page.screenshot({ path: info.outputPath(`materials-search-${width}.png`) });
  }
  await search.fill("steel");
  await projectPicker.selectOption(secondSite!.id);
  await expect(search).toHaveValue("");
  await expect(grid.getByRole("heading", { name: "No materials configured" })).toBeVisible();
  await projectPicker.selectOption(siteId);
  await expect(headings).toHaveCount(5);
});
