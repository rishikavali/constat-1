import { expect, test } from "@playwright/test";
import { reportingDateTrigger, setReportingPreset } from "./helpers";
import { checkRegisterStock } from "./material-stock-checks";
import { createLocalOwnerFixture, seedLocalLegacyStartDate } from "./local-owner-fixture";

test("Material Log starts empty and records two user-added materials with their own units", async ({ page }, info) => {
  const { admin, organizationId, ownerId, siteId } = await createLocalOwnerFixture(page, "Material Log QA", undefined, false);
  await page.goto("/materials");
  const filter = page.getByRole("combobox", { name: "Filter material" });
  const add = page.getByRole("button", { name: "Add Material Transaction", exact: true });
  const dialog = page.getByRole("dialog");
  const rows = page.locator(".material-record-table tbody tr");
  await expect(page.getByRole("heading", { name: "No materials configured" })).toBeVisible();
  await expect(add).toHaveCount(0);
  await expect(filter).toHaveCount(0);

  const materials = [
    { name: "25mm Steel", unit: "rods", quantity: "60" },
    { name: "Mortar mix", unit: "bags", quantity: "10.25" },
  ];
  for (const [index, { name, unit }] of materials.entries()) {
    if (index > 0) await page.goto("/tracking-groups/Materials");
    await page.getByRole("button", { name: "Add material", exact: true }).click();
    await dialog.getByRole("textbox", { name: /Material name/ }).fill(name);
    await dialog.getByRole("combobox").click();
    await dialog.getByRole("listbox").getByRole("option", { name: unit === "rods" ? "Add custom unit…" : unit, exact: true }).click();
    if (unit === "rods") await dialog.getByRole("textbox", { name: /Custom unit/ }).fill(unit);
    await dialog.getByRole("button", { name: "Add material", exact: true }).click();
    await expect(dialog).toBeHidden();
  }

  await page.goto("/materials?period=All+time");
  await expect(filter.locator("option")).toHaveText(["All materials", "25mm Steel", "Mortar mix"]);
  for (const { name, unit, quantity } of materials) {
    await add.first().click();
    const picker = dialog.getByRole("combobox", { name: /^Material/ });
    await expect(picker.locator("option")).toHaveText(["Choose a material", "25mm Steel", "Mortar mix"]);
    await picker.click();
    await dialog.getByRole("listbox").getByRole("option", { name, exact: true }).click();
    await expect(dialog.getByRole("heading", { name: `Add ${name}` })).toBeVisible();
    await dialog.getByLabel(`Quantity (${unit})`).fill(quantity);
    await dialog.getByLabel("Supplier").fill(`Source for ${name}`);
    await dialog.getByRole("button", { name: "Save record" }).click();
    await expect(dialog).toBeHidden();
    const row = rows.filter({ hasText: name });
    await expect(row).toContainText("Received");
    await expect(row.getByRole("cell", { name: quantity, exact: true })).toBeVisible();
    await expect(row.getByRole("cell", { name: unit, exact: true })).toBeVisible();
  }
  await page.reload();
  await expect(rows).toHaveCount(2);
  await filter.selectOption({ label: "25mm Steel" });
  await expect(rows).toHaveCount(1);
  await rows.getByRole("button", { name: /View 25mm Steel/ }).click();
  await expect(dialog).toContainText("Source for 25mm Steel");
  await expect(dialog.locator(".material-record-quantity")).toContainText(/60\s*rods/);
  await dialog.getByRole("button", { name: "Edit record" }).click();
  await dialog.getByLabel("Quantity (rods)").fill("61");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(rows).toContainText("61");
  await filter.selectOption({ label: "All materials" });
  await expect(rows).toHaveCount(2);
  await page.goto("/inventory");
  const inventory = page.locator("main tbody tr");
  await expect(inventory).toHaveCount(2);
  await expect(inventory.filter({ hasText: "25mm Steel" }).getByRole("cell").nth(3)).toHaveText("61");
  await expect(inventory.filter({ hasText: "Mortar mix" }).getByRole("cell").nth(3)).toHaveText("10.25");
  const steel = await inventory.filter({ hasText: "25mm Steel" }).getByRole("cell").allInnerTexts();
  await page.goto("/tracking-groups/Materials?period=All+time");
  await page.getByRole("region", { name: "25mm Steel", exact: true }).getByRole("link", { name: "25mm Steel" }).click();
  await checkRegisterStock(page, info, steel);
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Before a new site has a verified start date its setup must still be reachable.
  const other = await admin.from("projects").insert({
    organization_id: organizationId, name: "Empty log", site_name: "Empty log", location: "Local",
    requires_payment: false, created_by: ownerId,
  }).select("id, start_date").single();
  expect(other.error).toBeNull();
  expect(other.data?.start_date).toBeNull();
  await page.goto("/materials");
  const site = page.getByRole("combobox", { name: "Current project" });
  await site.selectOption(other.data!.id);
  await expect(page.getByRole("heading", { name: "No materials configured" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add material", exact: true })).toBeVisible();
  await expect(rows).toHaveCount(0);
  await expect(add).toHaveCount(0);
  await site.selectOption(siteId);
  await expect(rows).toHaveCount(2);
});

test("a new site adds its first material during setup and shows it in both inventories", async ({ page }, info) => {
  const { admin, organizationId, ownerId, siteId } = await createLocalOwnerFixture(page, "Configured materials QA", undefined, false);
  const project = await admin.from("projects").select("legacy_material_defaults").eq("id", siteId).single();
  expect(project.data?.legacy_material_defaults).toBe(false);

  const inventory = page.getByRole("region", { name: "Material inventory", exact: true });
  await expect(inventory.getByText("No materials configured.")).toBeVisible();
  await expect(inventory.getByRole("table")).toHaveCount(0);
  const checklist = page.getByRole("region", { name: "Set up this site" });
  const shortcut = page.getByRole("button", { name: "Site setup", exact: true });
  await expect(shortcut).toHaveAttribute("aria-expanded", "true");
  await checklist.getByRole("button", { name: "Add items" }).click();
  await page.getByRole("menuitem", { name: "Materials" }).click();
  await expect(page).toHaveURL(/\/tracking-groups\/Materials\?/);
  await expect(page.getByRole("heading", { name: "No materials configured" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("materials-empty.png"), fullPage: true });

  await page.goto("/dashboard");
  await expect(shortcut).toHaveAttribute("aria-expanded", "true");
  await checklist.getByRole("link", { name: "Choose what to track", exact: true }).click();
  const setup = page.getByRole("region", { name: "Tracking setup", exact: true });
  const materials = setup.getByRole("region", { name: "Materials", exact: true });
  await expect(setup.getByText("Configured materials QA sample site", { exact: true })).toBeVisible();
  await expect(materials.getByText("No materials added", { exact: true })).toBeVisible();
  await setup.getByRole("button", { name: "Confirm tracking setup" }).click();
  await expect(setup.getByText("Tracking setup confirmed.")).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const search = (await setup.getByRole("searchbox", { name: "Search trackers" }).boundingBox())!;
    const filter = (await setup.getByRole("combobox", { name: "Filter tracking groups" }).boundingBox())!;
    const machinery = (await setup.getByRole("region", { name: "Machinery", exact: true }).boundingBox())!;
    const workforce = (await setup.getByRole("region", { name: "Workforce", exact: true }).boundingBox())!;
    expect(Math.abs(search.y - filter.y)).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width === 1440) {
      expect(machinery.y).toBe(workforce.y);
      expect(machinery.x + machinery.width).toBeLessThan(workforce.x);
      await setup.getByRole("button", { name: "Tracking setup actions" }).click();
      await expect(page.getByRole("menuitem", { name: "Reset to defaults" })).toBeVisible();
      await page.screenshot({ path: info.outputPath("tracking-setup-1440.png") });
      await page.keyboard.press("Escape");
    } else {
      expect(machinery.x).toBe(workforce.x);
      expect(machinery.y + machinery.height).toBeLessThan(workforce.y);
      await page.screenshot({ path: info.outputPath("tracking-setup-390.png"), fullPage: true });
    }
  }
  await materials.getByRole("button", { name: "Add material", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add material" });
  await dialog.getByRole("textbox", { name: /Material name/ }).fill("25mm Steel");
  await dialog.getByRole("combobox").click();
  await page.getByRole("listbox").getByRole("option", { name: "Add custom unit…" }).click();
  await dialog.getByRole("textbox", { name: /Custom unit/ }).fill("rods");
  await dialog.getByRole("button", { name: "Add material", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const materialLink = materials.getByRole("link", { name: "25mm Steel Activity" });
  await expect(materialLink).toBeVisible();
  await expect(materials.getByText("No materials added", { exact: true })).toHaveCount(0);
  const { data: other, error: otherError } = await admin.from("projects").insert({
    organization_id: organizationId, name: "Second tracking setup QA site", site_name: "Second tracking setup QA site",
    location: "Disposable local", requires_payment: false, created_by: ownerId,
  }).select("id").single();
  expect(otherError).toBeNull();
  seedLocalLegacyStartDate(other!.id);
  await page.reload();
  const picker = page.getByRole("combobox", { name: "Current project" });
  await picker.selectOption(other!.id);
  await expect(setup.getByText("Second tracking setup QA site", { exact: true })).toBeVisible();
  await expect(materials.getByText("No materials added", { exact: true })).toBeVisible();
  await expect(materialLink).toHaveCount(0);
  await picker.selectOption(siteId);
  await expect(materialLink).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/tracking-groups/Materials");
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

  await expect(shortcut).toHaveAttribute("aria-expanded", "false");
  await shortcut.click();
  await checklist.getByRole("button", { name: "Add items" }).click();
  await expect(page.getByRole("menuitem", { name: "Materials", exact: true })).toHaveCount(0);
});

test("Materials search filters the selected site's cards and keeps the toolbar aligned", async ({ page }, info) => {
  const { admin, organizationId, ownerId, siteId } = await createLocalOwnerFixture(page, "Materials search QA");
  await expect(page.getByRole("heading", { name: "Today on site", exact: true })).toBeVisible();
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
