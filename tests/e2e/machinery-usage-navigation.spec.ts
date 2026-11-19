import { expect, test } from "@playwright/test";
import { createLocalOwnerFixture } from "./local-owner-fixture";

test("Machinery Usage keeps its heading while the registered fleet loads or fails", async ({ page }) => {
  await createLocalOwnerFixture(page, "Fleet navigation QA");
  const description = "View and record machine usage for this site.";
  const heading = page.locator(".daily-machinery-page .page-heading");
  const request = "**/rest/v1/rpc/daily_usage_fleet";
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(request, async route => {
    await pending;
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Fleet temporarily unavailable" }) });
  });
  try {
    await page.goto("/daily-machinery-usage");
    await expect(page.getByText("Loading the site fleet…")).toBeVisible();
    expect(await heading.locator("h1").innerText()).toBe("Machinery Usage");
    expect(await heading.locator("p").innerText()).toBe(description);
  } finally {
    release();
  }
  await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
  await expect(heading.locator("p")).toHaveText(description);
  await page.unroute(request);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("button", { name: /Record usage/ })).toBeVisible();
  await expect(heading.locator("p")).toHaveText(description);
  const sidebar = page.locator("#workspace-sidebar");
  await sidebar.getByRole("button", { name: "Expand Machinery" }).click();
  const machines = sidebar.getByRole("link", { name: "Machines", exact: true });
  const usage = sidebar.getByRole("link", { name: "Machinery Usage", exact: true });
  await machines.click();
  let finishFleet!: () => void;
  const delayed = new Promise<void>(resolve => { finishFleet = resolve; });
  await page.route(request, async route => {
    await delayed;
    await route.fulfill({ json: [] });
  });
  try {
    await usage.click();
    await expect(page.getByText("Loading the site fleet…")).toBeVisible();
    await expect(heading.locator("p")).toHaveText(description);
    await machines.click();
  } finally {
    finishFleet();
  }
  await expect(page.locator(".machines-page .page-heading p")).toHaveText("Manage the machines available at this site.");
  await usage.click();
  await expect(page.getByRole("button", { name: /Record usage/ })).toBeVisible();
  await expect(heading.locator("p")).toHaveText(description);
});

test("the usage register looks the same on direct, sidebar and history navigation", async ({ page }, testInfo) => {
  await createLocalOwnerFixture(page, "Fleet register QA");
  await page.goto("/machinery");
  await page.getByRole("button", { name: "Add machine", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Machine name").fill("QA mixer");
  await dialog.getByLabel("Machine type").fill("Mixer");
  await dialog.getByLabel("Meter unit").selectOption("Hours");
  await dialog.getByRole("button", { name: "Save machine" }).click();
  await expect(dialog).toBeHidden();
  await page.goto("/daily-machinery-usage");
  await page.getByRole("button", { name: "Record usage" }).click();
  await dialog.getByRole("combobox", { name: /Machine/ }).selectOption({ label: "QA mixer" });
  await dialog.getByLabel(/Opening meter/).fill("10");
  await dialog.getByLabel(/Closing meter/).fill("18");
  await dialog.getByRole("button", { name: "Save usage" }).click();
  await expect(dialog).toBeHidden();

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
      ".dashboard-standing-filter-trigger", ".search-input", ".machinery-usage-toolbar .btn",
      ".table-panel", "th", "td", ".machinery-usage-actions button",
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
