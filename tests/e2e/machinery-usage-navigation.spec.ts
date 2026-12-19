import { expect, test, type Page } from "@playwright/test";
import { createLocalOwnerFixture } from "./local-owner-fixture";

async function saveUsageFixture(page: Page, daysAgo = 0) {
  await page.goto("/machinery");
  await page.getByRole("button", { name: "Add machine", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Machine name").fill("QA mixer");
  await dialog.getByLabel("Machine type").fill("Mixer");
  await dialog.getByLabel("Meter unit").selectOption("Hours");
  await dialog.getByRole("button", { name: "Save machine" }).click();
  await expect(dialog).toBeHidden();
  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: "Record one machine" }).click();
  const date = dialog.getByLabel("Choose date", { exact: true });
  const earlier = new Date(`${await date.inputValue()}T12:00:00Z`);
  earlier.setUTCDate(earlier.getUTCDate() - daysAgo);
  const day = earlier.toISOString().slice(0, 10);
  await date.fill(day);
  const picker = dialog.getByRole("combobox", { name: /Machine/ });
  const machineId = await picker.selectOption({ label: "QA mixer" });
  await expect(dialog.getByText("Machine type: Mixer")).toBeVisible();
  await dialog.getByRole("spinbutton", { name: /Opening meter/ }).fill("10");
  await dialog.getByRole("spinbutton", { name: /Closing meter/ }).fill("18");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".machinery-usage-records-table")).toContainText("8 h");
  return { day, machineId: machineId[0] };
}

test("saved usage remains usable while the fleet loads and after a fleet error", async ({ page }) => {
  await createLocalOwnerFixture(page, "Fleet navigation QA");
  const { day, machineId } = await saveUsageFixture(page, 1);
  const description = "View and record machine usage for this site.";
  const heading = page.locator(".daily-machinery-page .page-heading");
  const row = page.locator(".machinery-usage-records-table").getByRole("row", { name: /QA mixer/ });
  const view = page.getByRole("dialog", { name: /Machinery Usage ·/ });
  const add = page.getByRole("dialog", { name: "Record usage", exact: true });
  const edit = page.getByRole("dialog", { name: "Edit usage", exact: true });
  const request = "**/rest/v1/rpc/daily_usage_fleet";
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(request, async route => {
    await pending;
    await route.fulfill({ status: 503, json: { message: "Fleet temporarily unavailable" } });
  });
  const fleetStarted = page.waitForRequest(request);
  try {
    await page.goto("/daily-machinery-usage?period=All+time");
    await fleetStarted;
    await expect(row).toContainText("8 h");
    await expect(row.getByRole("cell", { name: "Mixer", exact: true })).toBeVisible();
    await expect(heading.locator("p")).toHaveText(description);
    const search = page.getByPlaceholder("Search records…");
    await search.fill("unmatched machine");
    await expect(page.getByText("No matching records")).toBeVisible();
    await search.fill("QA mixer");
    await row.getByRole("button", { name: /View QA mixer usage/ }).click();
    await expect(view).toContainText("10 → 18 h");
    await view.getByRole("button", { name: "Edit record", exact: true }).click();
    await expect(edit.getByRole("status")).toHaveText("Loading the site fleet…");
    await expect(edit.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await edit.getByRole("button", { name: "Cancel" }).click();
    await expect(edit).toBeHidden();
    await page.getByRole("button", { name: "Record one machine", exact: true }).click();
    await expect(add.getByRole("status")).toHaveText("Loading the site fleet…");
  } finally {
    release();
  }
  await expect(add.getByRole("alert")).toContainText("Fleet temporarily unavailable");
  await add.getByRole("button", { name: "Cancel" }).click();
  await expect(add).toBeHidden();
  await expect(row).toContainText("8 h");
  await expect(heading.locator("p")).toHaveText(description);
  await page.goto(`/daily-machinery-usage?machineId=${machineId}&period=Custom&from=${day}&to=${day}&viewDate=${day}`);
  await expect(view).toContainText("10 → 18 h");
  await view.getByRole("button", { name: "Edit record", exact: true }).click();
  await expect(edit.getByRole("alert")).toContainText("Fleet temporarily unavailable");
  await edit.getByRole("button", { name: "Cancel" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole("button", { name: /^Machinery Usage date range: Custom,/ })).toBeVisible();
  await expect(page.locator(".machinery-register-filter")).toContainText("QA mixer");
  await expect(row).toContainText("8 h");
  await page.getByRole("button", { name: "Record one machine", exact: true }).click();
  await expect(add.getByRole("alert")).toContainText("Fleet temporarily unavailable");
  await page.unroute(request);
  await add.getByRole("button", { name: "Retry", exact: true }).click();
  const picker = add.getByRole("combobox", { name: /Machine/ });
  await picker.selectOption({ label: "QA mixer" });
  await expect(picker).toHaveValue(machineId);
  await add.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("alertdialog", { name: "Unsaved changes" }).getByRole("button", { name: "Discard changes" }).click();
  await expect(add).toBeHidden();
  await row.getByRole("button", { name: /View QA mixer usage/ }).click();
  await view.getByRole("button", { name: "Edit record", exact: true }).click();
  await expect(edit.getByRole("combobox", { name: /Machine/ })).toHaveValue(machineId);
  await expect(edit.getByRole("spinbutton", { name: /Closing meter/ })).toHaveValue("18");
});

test("the usage register looks the same on direct, sidebar and history navigation", async ({ page }, testInfo) => {
  await createLocalOwnerFixture(page, "Fleet register QA");
  await saveUsageFixture(page);

  const register = page.locator(".daily-machinery-page");
  const sidebar = page.locator("#workspace-sidebar");
  const openPage = async (name: string) => {
    await sidebar.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
  };
  const appearance = async (name: string) => {
    await expect(register.getByRole("row", { name: /QA mixer/ })).toBeVisible();
    await page.mouse.move(0, 0);
    const image = await register.screenshot({ animations: "disabled" });
    await testInfo.attach(name, { body: image, contentType: "image/png" });
    const styles = await register.evaluate(element => [
      ".dashboard-standing-filter-trigger", ".search-input", ".register-toolbar .btn",
      ".table-panel", "th", "td", ".workspace-record-trigger",
    ].map(selector => {
      const target = element.querySelector(selector)!;
      const style = getComputedStyle(target);
      const bounds = target.getBoundingClientRect();
      return [style.border, style.borderRadius, style.backgroundColor, style.padding, style.font, style.boxShadow, bounds.width, bounds.height];
    }));
    return styles;
  };
  await page.goto("/daily-machinery-usage");
  const direct = await appearance("direct");
  await openPage("Machinery");
  await sidebar.getByRole("button", { name: "Expand Machinery" }).click();
  await openPage("Machines");
  await openPage("Diesel Log");
  await openPage("Machinery Usage");
  for (const path of ["sidebar", "history", "refresh"]) {
    if (path === "history") {
      await page.goBack();
      await expect(page.getByRole("heading", { name: "Diesel Log", exact: true })).toBeVisible();
      await page.goForward();
    }
    if (path === "refresh") await page.reload();
    const returned = await appearance(path);
    expect(returned).toEqual(direct);
  }
});
