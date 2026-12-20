import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createLocalOwnerFixture, seedLocalLegacyStartDate } from "./local-owner-fixture";

test("Daily site report keeps the picker available through loading, retry and an empty result", async ({ page }) => {
  await createLocalOwnerFixture(page, "Report retry QA");
  const hold = Promise.withResolvers<void>();
  const request = "**/api/workspace/on-site?*view=report";
  await page.route(request, async route => {
    await hold.promise;
    await route.fulfill({ status: 503, json: { error: "Report temporarily unavailable" } });
  });
  const picker = page.getByRole("combobox", { name: "Report", exact: true });
  const print = page.getByRole("button", { name: "Print / Save as PDF" });
  try {
    await page.goto("/data");
    await expect(page.getByText("Loading daily site report…")).toBeVisible();
    await expect(picker).toBeEnabled();
    await expect(print).toBeDisabled();
  } finally {
    hold.resolve();
  }
  await expect(page.getByText("Report temporarily unavailable")).toBeVisible();
  await expect(picker).toBeEnabled();
  await page.unroute(request);
  await page.getByRole("button", { name: "Retry report" }).click();
  await expect(page.getByRole("region", { name: "Report preview" })).toContainText("No matching records.");
  await expect(print).toBeDisabled();
});

test("registered Machines and their reports follow the selected site", async ({ page }) => {
  const { admin, organizationId, ownerId, siteId } = await createLocalOwnerFixture(page, "Machine reports QA");
  const { data: second, error } = await admin.from("projects").insert({
    organization_id: organizationId, name: "Separate machine site", site_name: "Separate machine site",
    location: "Disposable local", requires_payment: false, created_by: ownerId,
  }).select("id").single();
  expect(error).toBeNull();
  const secondId = second!.id;
  seedLocalLegacyStartDate(secondId);
  await page.goto("/machinery?period=All+time");
  const selector = page.getByRole("combobox", { name: "Current project" });
  for (const [id, name, type, unit] of [
    [siteId, "Launcher A", "Gantry", "Hours"],
    [secondId, "Loader B", "Skid steer", "Kilometres"],
  ]) {
    await selector.selectOption(id);
    await page.getByRole("button", { name: "Add machine", exact: true }).first().click();
    const form = page.getByRole("dialog", { name: "Add machine", exact: true });
    await form.getByLabel("Machine name").fill(name);
    await form.getByLabel("Machine type").fill(type);
    await form.getByLabel("Meter unit").selectOption(unit);
    await form.getByRole("button", { name: "Save machine" }).click();
    await expect(form).toBeHidden();
    await expect(page.getByRole("region", { name: "Records table" }).getByRole("cell", { name: type, exact: true })).toBeVisible();
  }
  await selector.selectOption(siteId);
  const register = page.getByRole("region", { name: "Records table" });
  await expect(register.getByRole("columnheader", { name: "Machine type" })).toBeVisible();
  await expect(register.getByRole("cell", { name: "Gantry" })).toBeVisible();
  await expect(register.getByRole("cell", { name: "Skid steer" })).toHaveCount(0);
  await page.getByPlaceholder("Search machines…").fill("Gantry");
  await expect(register.getByRole("button", { name: "View Launcher A" })).toBeVisible();
  await register.getByRole("button", { name: "View Launcher A" }).click();
  await expect(page.getByRole("dialog", { name: "Launcher A" })).toContainText("Gantry");

  await page.goto("/data");
  const reports = page.getByRole("combobox", { name: "Report", exact: true });
  const preview = page.getByRole("region", { name: "Report preview" });
  const exportCsv = async () => {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export report" }).click();
    return readFile((await (await download).path())!, "utf8");
  };
  await reports.selectOption("machinery");
  await expect(preview).toContainText("Machine reports QA sample site — Disposable local");
  const firstCsv = await exportCsv();
  expect(firstCsv).toContain('"Launcher A","Gantry"');
  expect(firstCsv).not.toContain("Loader B");

  await selector.selectOption(secondId);
  await reports.selectOption("machinery");
  await expect(preview).toContainText("Separate machine site — Disposable local");
  const secondCsv = await exportCsv();
  expect(secondCsv).toContain('"Loader B","Skid steer"');
  expect(secondCsv).not.toContain("Launcher A");
});
