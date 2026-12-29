import { expect, test } from "@playwright/test";

const accountEmail = "tester@example.test";
const customer = {
  email: "customer@example.test",
  companyName: "Juniper Construction",
  siteName: "Juniper Heights",
  location: "Pune",
};

for (const width of [1440, 375]) {
  test(`fresh and reserved signup email at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    let state = "empty";
    let submitted;
    await page.route("**/api/registration/checkout", route => {
      if (route.request().method() === "POST") {
        submitted = route.request().postDataJSON();
        return route.fulfill({ status: 503, json: { error: "Plan unavailable" } });
      }
      return route.fulfill({
        status: state === "unavailable" ? 503 : 200,
        json: state === "empty"
          ? { mode: "test", state, accountEmail, canChangeEmail: true }
          : { mode: "test", state, ...customer },
      });
    });
    await page.goto("/subscribe");
    const email = page.locator('input[type="email"]');
    await expect(email).toHaveValue(accountEmail);
    await expect(email).toBeEditable();
    await expect(email).toHaveAccessibleDescription("");
    await expect(page.locator("#checkout-email-help")).toHaveCount(0);
    await page.locator(".registration-form").screenshot({ path: info.outputPath("fresh.png") });
    await email.fill(customer.email);
    await page.getByLabel("Company Name").fill(customer.companyName);
    await page.getByLabel("Project name").fill(customer.siteName);
    await page.getByLabel("Site location").fill(customer.location);
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText("Plan unavailable");
    expect(submitted).toEqual(customer);
    await expect(email).toBeEditable();
    await expect(email).toHaveValue(customer.email);
    for (state of ["abandoned", "unavailable"]) {
      await page.reload();
      await expect(email).toHaveValue(customer.email);
      await expect(email).not.toBeEditable();
      await expect(email).toHaveAccessibleDescription(/locked.*saved checkout/);
      await page.locator(".registration-form").screenshot({ path: info.outputPath(`${state}.png`) });
      await expect(page.getByRole("button", { name: "Check payment status" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Resume checkout" }))
        .toHaveCount(state === "abandoned" ? 1 : 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  });
}
