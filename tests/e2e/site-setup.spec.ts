import { expect, test } from "@playwright/test";
import { createLocalOwnerFixture, seedLocalLegacyStartDate } from "./local-owner-fixture";

test("Dashboard and My Sites open the right setup checklist and all four steps keep that site", async ({ page }, info) => {
  const { admin, organizationId, ownerId, siteId } = await createLocalOwnerFixture(page, "Setup North");
  const picker = page.getByRole("combobox", { name: "Current project" });
  const shortcut = page.getByRole("button", { name: "Site setup", exact: true });
  const checklist = page.getByRole("region", { name: "Set up this site" });
  await expect(picker).toHaveValue(siteId);
  await expect(shortcut).toHaveAttribute("aria-expanded", "true");
  await expect(checklist.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await expect(checklist.getByRole("link", { name: "Add your team" })).toHaveAttribute("href", `/users?reportSite=${siteId}`);
  await shortcut.click();
  await expect(checklist).toBeHidden();
  await page.reload();
  await expect(shortcut).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText("0 of 4 steps complete", { exact: true })).toBeVisible();

  const { data: other, error } = await admin.from("projects").insert({
    organization_id: organizationId, name: "Setup South", site_name: "Setup South",
    location: "Disposable local", requires_payment: false, created_by: ownerId,
  }).select("id").single();
  expect(error).toBeNull();
  const south = other!.id;
  seedLocalLegacyStartDate(south);
  await page.goto("/my-sites");
  await expect(picker).toHaveValue(siteId);
  await expect(shortcut).toHaveCount(2);
  const row = page.getByRole("row").filter({ hasText: "Setup South" });
  await row.screenshot({ path: info.outputPath("site-actions.png") });
  await row.getByRole("button", { name: "Site setup", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/dashboard" && url.searchParams.get("siteSetup") === south);
  await expect(picker).toHaveValue(south);
  await expect(checklist.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await checklist.screenshot({ path: info.outputPath("setup-steps.png") });

  const checkDestination = async (path: string) => {
    await expect(page).toHaveURL(url => url.pathname === path && url.searchParams.get("reportSite") === south);
    await expect(picker).toHaveValue(south);
  };
  const revisit = async () => {
    await page.goBack();
    await expect(checklist).toBeVisible();
    await expect(picker).toHaveValue(south);
  };
  await checklist.getByRole("link", { name: "Add your team" }).click();
  await checkDestination("/users");
  await expect(page.getByRole("combobox", { name: "Site", exact: true })).toHaveValue(south);
  await revisit();
  await checklist.getByRole("link", { name: "Choose what to track" }).click();
  await checkDestination("/custom-tracking");
  const tracking = page.getByRole("region", { name: "Tracking setup" });
  await expect(tracking.getByText("Setup South")).toBeVisible();
  await tracking.getByRole("button", { name: "Confirm tracking setup" }).click();
  await expect(tracking.getByText("Tracking setup confirmed.")).toBeVisible();
  await revisit();
  await checklist.getByRole("button", { name: "Add items for your registers" }).click();
  await expect(page.getByRole("menuitem", { name: "Machines" })).toHaveAttribute("href", `/machinery?reportSite=${south}`);
  await expect(page.getByRole("menuitem", { name: "Stores inventory" })).toHaveAttribute("href", `/stores?tab=items&reportSite=${south}`);
  await page.getByRole("menuitem", { name: "Work items" }).click();
  await checkDestination("/work-log");
  await expect(page.getByRole("tab", { name: "Work items" })).toHaveAttribute("aria-selected", "true");
  await revisit();
  await checklist.getByRole("link", { name: "Record your first entry" }).click();
  await checkDestination("/on-site");
  await expect(page.getByRole("button", { name: "Record labour count" })).toBeVisible();
  await revisit();
  await picker.selectOption(siteId);
  await expect(shortcut).toHaveAttribute("aria-expanded", "false");
  await expect(checklist).toBeHidden();
  await expect(page).toHaveURL(url => !url.searchParams.has("siteSetup"));

  await picker.selectOption(south);
  const bar = page.locator(".dashboard-site-setup");
  await expect(bar).toContainText("1 of 4 steps complete");
  await expect(shortcut).toHaveAttribute("aria-expanded", "false");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(bar.getByText("1 of 4 steps complete")).toBeVisible();
    expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(44);
    await bar.screenshot({ path: info.outputPath(`setup-compact-${width}.png`) });
  }
  await shortcut.click();
  await expect(checklist).toBeVisible();
  await expect(page).toHaveURL(url => !url.searchParams.has("siteSetup"));
  await page.reload();
  await expect(checklist.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await page.setViewportSize({ width: 1440, height: 900 });
  await picker.selectOption(siteId);
  await expect(bar).toContainText("0 of 4 steps complete");
  await expect(shortcut).toHaveAttribute("aria-expanded", "false");
  await picker.selectOption(south);
  await expect(checklist.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await expect(shortcut).toHaveAttribute("aria-expanded", "true");
});

test("completed setup is hidden on Dashboard and revisitable from My Sites on desktop and narrow screens", async ({ page }, info) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const shortcut = page.getByRole("button", { name: "Site setup", exact: true });
  const checklist = page.getByRole("region", { name: "Site setup complete" });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const bar = page.locator(".dashboard-site-setup");
    await expect(page.getByRole("heading", { name: "Site standing" })).toBeVisible();
    await expect(bar).toHaveCount(0);
    await page.goto("/my-sites");
    await shortcut.click();
    await expect(page).toHaveURL(url => url.searchParams.get("siteSetup") === "project-demo");
    await expect(checklist.getByText("4 of 4 steps complete", { exact: true })).toBeVisible();
    await expect(checklist.getByRole("link")).toHaveCount(3);
    await expect(checklist.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "4");
    await expect(checklist.getByText("Done", { exact: true })).toHaveCount(4);
    await bar.screenshot({ path: info.outputPath(`setup-open-${width}.png`) });
    await checklist.getByRole("button", { name: "Add items for your registers" }).click();
    await expect(page.getByRole("menuitem", { name: "Work items" })).toHaveAttribute("href", /tab=items&reportSite=project-demo/);
    await page.keyboard.press("Escape");
    await shortcut.click();
    await expect(page).toHaveURL(url => !url.searchParams.has("siteSetup"));
    await expect(bar).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
