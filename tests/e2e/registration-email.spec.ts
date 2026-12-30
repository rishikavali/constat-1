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
      if (state === "abandoned") {
        await page.getByRole("button", {name: "Continue another signup"}).click();
        await expect(page.getByLabel(/Email Address/)).toHaveValue("");
        await expect(page.getByRole("button", {name: /Email me/})).toBeVisible();
        await expect(page.getByRole("button", {name: "Resume checkout"})).toHaveCount(0);
      }
    }
  });
}

for (const width of [1440, 375]) {
  test(`recover a paid signup without another payment at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let paymentStarts = 0;
    await page.route("**/api/registration/checkout", route => {
      if (route.request().method() === "POST") paymentStarts++;
      return route.fulfill({ json: { state: "empty", mode: "test" } });
    });
    const token = "x".repeat(43);
    await page.route("**/api/registration/recovery", route => {
      const data = route.request().postDataJSON();
      if (data.email) {
        expect(data).toEqual({email: customer.email});
        return route.fulfill({status: 202, json: {requested: true}});
      }
      expect(data).toEqual({token});
      return route.fulfill({status: 400, json: {error: "Link expired"}});
    });
    await page.goto("/subscribe");
    await page.getByRole("button", { name: "Continue signup" }).click();
    await page.getByLabel(/Email Address/).fill(customer.email);
    await page.getByRole("button", { name: /Email me/ }).click();
    await expect(page.getByText(/single-use link/)).toBeVisible();
    await page.goto("/subscribe#resume=" + token);
    await page.reload();
    const resume = page.getByRole("button", { name: "Continue signup" });
    await expect(resume).toBeVisible();
    expect(new URL(page.url()).hash).toBe("");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await resume.click();
    await expect(page.locator("form").getByRole("alert")).toContainText("Link expired");
    expect(paymentStarts).toBe(0);
  });
}

for (const width of [1440, 375]) {
  test(`duplicate signup continues the same unpaid checkout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let verified = false;
    let requests = 0;
    await page.route("**/api/registration/checkout", route => {
      if (route.request().method() === "POST") {
        requests++;
        return route.fulfill({ status: 409, json: { canRecover: true } });
      }
      return route.fulfill({ json: verified ? { state: "abandoned", ...customer } : { state: "empty" } });
    });
    const token = "y".repeat(43);
    await page.route("**/api/registration/recovery", route => {
      verified = route.request().postDataJSON().token === token;
      return route.fulfill({ json: { resumed: verified } });
    });
    await page.goto("/subscribe");
    await page.getByLabel("Email Address").fill(customer.email);
    await page.getByLabel("Company Name").fill("Another company");
    await page.getByLabel("Project name").fill("Another site");
    await page.getByLabel("Site location").fill("Delhi");
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await expect(page.getByRole("heading", { name: "Continue signup" })).toBeVisible();
    await expect(page.getByLabel("Email Address")).toHaveValue(customer.email);
    await expect(page.getByLabel("Project name")).toHaveCount(0);
    await page.goto("/subscribe#resume=" + token);
    await page.reload();
    await page.getByRole("button", { name: "Continue signup" }).click();
    await expect(page.getByRole("button", { name: "Resume checkout" })).toBeVisible();
    await expect(page.getByLabel("Project name")).toHaveValue(customer.siteName);
    await expect(page.getByLabel("Email Address")).not.toBeEditable();
    expect(requests).toBe(1);
  });
}
