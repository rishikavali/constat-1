import { expect, test } from "@playwright/test";
import { login } from "./helpers";
import { createLegacyLocalProject } from "./legacy-project-fixture";
import { createLocalOwnerFixture } from "./local-owner-fixture";

async function createProject(
  page: import("@playwright/test").Page,
  name: string,
  site: string,
) {
  await createLegacyLocalProject(page, name, site);
}

test("Supabase owner manages isolated machinery across projects and sessions", async ({
  page,
  browser,
  baseURL,
}) => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const unexpectedServerErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    // Grandfathered local fixtures have no verified first-payment start date.
    if (response.status() >= 500 && !(response.status() === 503 && response.url().includes("/date-boundary")))
      unexpectedServerErrors.push(`${response.status()} ${response.url()}`);
  });

  const { email, password } = await createLocalOwnerFixture(page, "Phase Three Machinery Owner");

  await createProject(page, `North Bridge ${suffix}`, "North bank");
  await page.goto("/machinery");
  await expect(page.getByText("No entries yet.")).toBeVisible();
  await page.getByRole("button", { name: "Add machine" }).first().click();
  const createDialog = page.getByRole("dialog");
  await createDialog.getByRole("button", { name: "Save machine" }).click();
  await expect(createDialog.getByText("This field is required.")).toHaveCount(2);
  await createDialog.getByLabel("Machine name").fill("North Excavator");
  await createDialog.getByLabel("Machine type").fill("Excavator");
  await createDialog
    .getByLabel("Registration / identification")
    .fill("NORTH-EX-01");

  let insertRequests = 0;
  await page.route(/\/rest\/v1\/machines(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "POST") {
      insertRequests += 1;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    await route.continue();
  });
  const saveRecord = createDialog.locator('button[type="submit"]');
  const saveRequest = saveRecord.click();
  await expect(saveRecord).toBeDisabled();
  await expect(saveRecord).toHaveText("Saving machine…");
  await saveRequest;
  await expect(createDialog).toHaveCount(0);
  await page.unroute(/\/rest\/v1\/machines(?:\?.*)?$/);
  expect(insertRequests).toBe(1);
  await expect(page.locator("tbody")).toContainText("North Excavator");

  const browserStorage = await page.evaluate(() =>
    Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)]),
  );
  expect(JSON.stringify(browserStorage)).not.toContain("North Excavator");

  await page.reload();
  await expect(page.locator("tbody")).toContainText("North Excavator");
  await page.getByRole("button", { name: "View North Excavator" }).click();
  await expect(page.getByRole("dialog")).toContainText("NORTH-EX-01");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).first().click();

  await page.getByRole("button", { name: "View North Excavator" }).click();
  await page.getByRole("dialog", { name: "North Excavator" }).getByRole("button", { name: "Edit record" }).click();
  const editDialog = page.getByRole("dialog");
  await editDialog.getByLabel("Machine name").fill("North Excavator Updated");
  let failedOnce = false;
  await page.route(/\/rest\/v1\/machines(?:\?.*)?$/, async (route) => {
    if (!failedOnce && route.request().method() === "PATCH") {
      failedOnce = true;
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          code: "PHASE3_TEST",
          message: "Temporary local database test failure.",
        }),
      });
      return;
    }
    await route.continue();
  });
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(
    editDialog.getByText("Temporary local database test failure."),
  ).toBeVisible();
  await page.unroute(/\/rest\/v1\/machines(?:\?.*)?$/);
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(editDialog).toHaveCount(0);
  await expect(page.locator("tbody")).toContainText("North Excavator Updated");

  await createProject(page, `South Road ${suffix}`, "South section");
  await page.goto("/machinery");
  await expect(page.getByText("No entries yet.")).toBeVisible();
  await page.getByRole("button", { name: "Add machine" }).first().click();
  const southDialog = page.getByRole("dialog");
  await southDialog.getByLabel("Machine name").fill("South Tractor");
  await southDialog.getByLabel("Machine type").fill("Tractor");
  await southDialog.getByRole("button", { name: "Save machine" }).click();
  await expect(page.locator("tbody")).toContainText("South Tractor");
  await expect(page.locator("tbody")).not.toContainText("North Excavator");

  await page
    .getByLabel("Current project").first()
    .selectOption({ label: `North Bridge ${suffix} — Pune` });
  await expect(page.locator("tbody")).toContainText("North Excavator Updated");
  await expect(page.locator("tbody")).not.toContainText("South Tractor");
  await page.reload();
  await expect(page.getByLabel("Current project").first()).toContainText(
    `North Bridge ${suffix}`,
  );
  await expect(page.locator("tbody")).toContainText("North Excavator Updated");

  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/login$/);
  await login(page, email, password);
  await page.goto("/machinery");
  await expect(page.locator("tbody")).toContainText("North Excavator Updated");

  const secondContext = await browser.newContext({ baseURL });
  const secondPage = await secondContext.newPage();
  await login(secondPage, email, password);
  await secondPage.goto("/machinery");
  await expect(secondPage.locator("tbody")).toContainText(
    "North Excavator Updated",
  );
  await secondContext.close();

  await page.getByRole("button", { name: "View North Excavator Updated" }).click();
  await page.getByRole("dialog", { name: "North Excavator Updated" }).getByRole("button", { name: "Delete record" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete record" }).click();
  await expect(page.getByText("No entries yet.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No entries yet.")).toBeVisible();

  expect(pageErrors).toEqual([]);
  expect(unexpectedServerErrors).toEqual([]);
  expect(
    consoleErrors.filter(
      (message) =>
        !message.includes("status of 400") &&
        !message.includes("400 (Bad Request)") &&
        !message.includes("status of 503 (Service Unavailable)"),
    ),
  ).toEqual([]);
  expect(
    consoleErrors.filter(
      (message) =>
        message.includes("status of 400") ||
        message.includes("400 (Bad Request)"),
    ),
  ).toHaveLength(1);
});
