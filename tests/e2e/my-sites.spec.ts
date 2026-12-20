import { expect, test } from "@playwright/test";
import { createLocalOwnerFixture, seedLocalLegacyStartDate } from "./local-owner-fixture";

test("My Sites keeps the current site, filters and last-row actions usable at both widths", async ({ page }, info) => {
  const { admin, organizationId, ownerId } = await createLocalOwnerFixture(page, "North");
  const project = { organization_id: organizationId, created_by: ownerId, requires_payment: false };
  const { data, error } = await admin.from("projects").insert([
    { ...project, name: "Bridge works", site_name: "Bridge works", location: "West Yard" },
    { ...project, name: "Old depot", site_name: "Old depot", location: "South" },
  ]).select("id");
  expect(error).toBeNull();
  for (const site of data!) seedLocalLegacyStartDate(site.id);
  await page.goto("/my-sites");
  await page.getByRole("button", { name: "Manage site: Old depot" }).click();
  await page.getByRole("menuitem", { name: "Complete site" }).click();
  const completion = page.getByRole("dialog", { name: "Complete Old depot?" });
  await completion.getByRole("button", { name: "Complete site" }).click();
  await expect(completion).toBeHidden();
  const rows = page.locator(".site-directory tbody tr");
  const current = rows.filter({ hasText: "North sample site" });
  const search = page.getByRole("searchbox", { name: "Search sites" });
  const ongoing = page.getByRole("tab", { name: /Ongoing/ });
  const completed = page.getByRole("tab", { name: /Completed/ });
  const menu = page.getByRole("menu", { name: /^Manage / });

  for (const width of [1440, 390, 320]) {
    const viewport = { width, height: width === 1440 ? 900 : 844 };
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByRole("heading", { name: "My Sites" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Site", exact: true })).toBeVisible();
    await expect(ongoing).toHaveText(/Ongoing\s*2/);
    await expect(completed).toHaveText(/Completed\s*1/);
    await expect(current.locator("td").first()).toContainText("Disposable local");
    await expect(current.getByText("Current site")).toBeVisible();
    await expect(current.locator("td").nth(1)).toContainText("Free access");
    await expect(current.locator("td").nth(2)).toContainText("No paid subscription");
    await expect(rows.getByRole("button", { name: "Site setup" })).toHaveCount(2);
    const last = rows.last();
    const manage = last.getByRole("button", { name: /Manage site/ });
    if (width === 1440) {
      await expect(page.getByRole("columnheader")).toHaveText(["Site", "Access", "First payment date", "Actions"]);
      const setup = last.getByRole("button", { name: "Site setup" });
      expect((await setup.boundingBox())!.y).toBeCloseTo((await manage.boundingBox())!.y, 0);
    } else {
      await expect(current.getByText("First payment date", { exact: true })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath(`my-sites-${width}.png`) });
    // Put the final trigger near the viewport edge so the menu must open upwards.
    const edge = Math.ceil((await manage.boundingBox())!.y) + 60;
    await page.setViewportSize({ width, height: edge });
    await manage.click();
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(menu.getByRole("menuitem")).toHaveText(["Manage subscription", "Edit site", "Complete site", "Delete site"]);
    await expect(menu.getByRole("separator")).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Delete site" })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(manage).toBeFocused();
    await page.setViewportSize(viewport);
    await search.fill("west yard");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Bridge works");
    await expect(ongoing).toHaveText(/Ongoing\s*2/);
    await search.clear();
    await completed.click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Old depot");
    await expect(rows).toContainText("Completed — read-only");
    await expect(rows.getByRole("link", { name: "View history" })).toBeVisible();
    await expect(rows.getByRole("button", { name: "Site setup" })).toHaveCount(0);
    await ongoing.click();
    await expect(rows).toHaveCount(2);
  }
  await current.getByRole("button", { name: /Manage site/ }).click();
  await menu.getByRole("menuitem", { name: "Delete site" }).click();
  const confirmation = page.getByRole("dialog", { name: "Delete site permanently?" });
  await expect(confirmation).toContainText("North sample site");
  await expect(confirmation.getByRole("button", { name: "Delete site permanently" })).toBeDisabled();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(current).toBeVisible();
});

test("My Sites retains the checklist menu fallback when tracking access cannot be checked", async ({ page }) => {
  await createLocalOwnerFixture(page, "Setup fallback");
  await page.route("**/rest/v1/rpc/project_renewal_status", route => route.fulfill({ status: 503, json: {} }));
  await page.goto("/my-sites");
  const row = page.locator(".site-directory tbody tr");
  await expect(row).toContainText("Site status could not be checked");
  await expect(row.getByRole("button", { name: "Site setup" })).toHaveCount(0);
  await row.getByRole("button", { name: /Manage site/ }).click();
  await expect(page.getByRole("menuitem", { name: "View checklist" })).toBeEnabled();
});
