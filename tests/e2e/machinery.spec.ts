import { expect, test } from "@playwright/test";
import { login } from "./helpers";

async function createProject(
  page: import("@playwright/test").Page,
  name: string,
  site: string,
) {
  await page.goto("/projects");
  await page.getByRole("button", { name: "Add project" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name").fill(name);
  await dialog.getByLabel("Site name").fill(site);
  await dialog.getByLabel("Location").fill("Pune");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog).toHaveCount(0);
}

test("Supabase owner manages isolated machinery across projects and sessions", async ({
  page,
  browser,
  baseURL,
}) => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const email = `phase3-machinery-${suffix}@example.test`;
  const username = `phase3_machine_${suffix.replace("-", "_")}`.slice(0, 40);
  const password = "Test@1234";
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const unexpectedServerErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 500)
      unexpectedServerErrors.push(`${response.status()} ${response.url()}`);
  });

  await page.goto("/signup");
  await page.getByLabel("Full Name").fill("Phase Three Machinery Owner");
  await page.getByLabel("Email Address").fill(email);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: false }).first().fill(password);
  await page.getByLabel("Confirm Password").fill(password);
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page).toHaveURL(/onboarding\/company$/);
  await page.getByLabel("Company name").fill(`Phase Three ${suffix}`);
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page).toHaveURL(/projects$/);

  await createProject(page, `North Bridge ${suffix}`, "North bank");
  await page.goto("/machinery");
  await expect(page.getByText("No machinery records found.")).toBeVisible();
  await page.getByRole("button", { name: "Add Machine" }).first().click();
  const createDialog = page.getByRole("dialog");
  await createDialog.getByRole("button", { name: "Save record" }).click();
  await expect(createDialog.getByText("This field is required.")).toBeVisible();
  await createDialog.getByLabel("Machine name").fill("North Excavator");
  await createDialog.getByLabel("Machine type").selectOption("Excavator");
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
  await expect(saveRecord).toHaveText("Saving record…");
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
  await page.getByRole("button", { name: "View record" }).click();
  await expect(page.getByRole("dialog")).toContainText("NORTH-EX-01");
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Edit record" }).click();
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
  await expect(page.getByText("No machinery records found.")).toBeVisible();
  await page.getByRole("button", { name: "Add Machine" }).first().click();
  const southDialog = page.getByRole("dialog");
  await southDialog.getByLabel("Machine name").fill("South Tractor");
  await southDialog.getByLabel("Machine type").selectOption("Tractor");
  await southDialog.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator("tbody")).toContainText("South Tractor");
  await expect(page.locator("tbody")).not.toContainText("North Excavator");

  await page
    .getByLabel("Current project")
    .selectOption({ label: `North Bridge ${suffix} — Pune` });
  await expect(page.locator("tbody")).toContainText("North Excavator Updated");
  await expect(page.locator("tbody")).not.toContainText("South Tractor");
  await page.reload();
  await expect(page.getByLabel("Current project")).toContainText(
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

  await page.getByRole("button", { name: "Delete record" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("No machinery records found.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No machinery records found.")).toBeVisible();

  expect(pageErrors).toEqual([]);
  expect(unexpectedServerErrors).toEqual([]);
  expect(
    consoleErrors.filter(
      (message) =>
        !message.includes("status of 400") &&
        !message.includes("400 (Bad Request)"),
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
