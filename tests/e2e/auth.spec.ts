import { test, expect } from "@playwright/test";
import { login } from "./helpers";
test("landing navigation, mobile branding, reduced motion and login/logout", async ({
  page,
}) => {
  await page.goto("/");
  const landingMark = await page
    .locator(".landing-nav .logo-mark")
    .evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      color: getComputedStyle(element).color,
      radius: getComputedStyle(element).borderRadius,
    }));
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Construction tracking",
  );
  await page
    .getByRole("navigation", { name: "Public navigation" })
    .getByRole("link", { name: "Features" })
    .click();
  await expect(page).toHaveURL(/#features$/);
  await page.goto("/login");
  await expect(page.locator(".auth-visual img")).toHaveAttribute(
    "src",
    /constat-crane-building\.png/,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page
    .getByRole("navigation", { name: "Public navigation" })
    .getByRole("link", { name: "Login", exact: true })
    .click();
  const loginMark = await page
    .locator(".auth-mobile-brand .logo-mark")
    .evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      color: getComputedStyle(element).color,
      radius: getComputedStyle(element).borderRadius,
    }));
  expect(loginMark).toEqual(landingMark);
  await page.getByLabel("Email Address").fill("admin@constat.in");
  await page.getByLabel("Password").fill("Admin@123");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/dashboard$/);
  const appMark = await page
    .locator(".mobile-header-brand .logo-mark")
    .evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      color: getComputedStyle(element).color,
      radius: getComputedStyle(element).borderRadius,
    }));
  expect(appMark).toEqual(landingMark);
  await expect(page.locator(".mobile-header-brand small")).toBeVisible();
  await expect(page.getByLabel("Testing role")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Site overview",
  );
  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/login$/);
  await page.goto("/diesel");
  await expect(page).toHaveURL(/\/login\?next=%2Fdiesel$/);
  await page.getByLabel("Email Address").fill("admin@constat.in");
  await page.getByLabel("Password").fill("Admin@123");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/diesel$/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  expect(
    await page
      .locator(".public-brand-copy")
      .first()
      .evaluate((e) => getComputedStyle(e).animationName),
  ).toBe("none");
});

test("setup request, demo card, OTP and payment receipt persist safely", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Construction tracking/ }),
  ).toBeVisible();
  const heroImage = page.locator(".hero-construction-visual img").first();
  await expect(heroImage).toBeVisible();
  await expect(heroImage).toHaveAttribute("src", /constat-hero-building\.png/);
  await expect(page.locator(".hero-construction-visual img")).toHaveCount(6);
  await expect(page.locator(".hero-construction-visual svg")).toHaveCount(0);
  await expect(page.getByText("LIVE SITE OVERVIEW")).toHaveCount(0);
  await expect(page.getByText("Numbers that build progress")).toHaveCount(0);
  await expect(page.getByText("₹25,999")).toHaveCount(0);
  await expect(
    page.locator(".light-hero").getByRole("link", { name: "Login" }),
  ).toHaveCount(0);
  await expect(
    page.locator(".light-hero").getByRole("link", { name: "Sign Up" }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("navigation", { name: "Public navigation" })
      .getByRole("link", { name: "Login" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Public navigation" })
      .getByRole("link", { name: "View pricing" }),
  ).toBeVisible();
  await page.goto("/buy");
  await expect(page).toHaveURL(/buy$/);
  await expect(page.getByText("₹25,999")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Request Your Setup" }),
  ).toBeVisible();
  await page.getByLabel("Company Name").fill("Build Right Constructions");
  await page.getByLabel("Full Name").fill("Ravi Kumar");
  await page.getByLabel("Email Address").fill("ravi@example.com");
  await page.getByLabel("Phone Number").fill("+91 98765 43210");
  await page.getByLabel("Number of Sites").fill("3");
  await expect(page.getByLabel("Notes (optional)")).toHaveCount(0);
  await page.getByRole("button", { name: "Request ConStat Setup" }).click();
  await expect(page).toHaveURL(/buy\/payment\?request=/);
  await expect(
    page.getByRole("heading", { name: "ConStat Demo Payment" }),
  ).toBeVisible();
  await expect(page.getByText("No real money will be charged.")).toBeVisible();
  await page.getByLabel("Name on Card").fill("Ramesh Kumar");
  await page.getByLabel("Card Number").fill("4111 1111 1111 1111");
  await page.getByLabel("Expiry").fill("12/30");
  await page.getByLabel("CVV").fill("123");
  await page.getByRole("button", { name: "Pay ₹25,999" }).click();
  await expect(
    page.getByRole("heading", { name: "Verify Payment" }),
  ).toBeVisible();
  const beforeOtp = await page.evaluate(
    () => localStorage.getItem("constat.purchase-requests.v1") ?? "",
  );
  expect(beforeOtp).not.toContain("4111111111111111");
  expect(beforeOtp).not.toContain("4111 1111 1111 1111");
  expect(beforeOtp).not.toContain('"cvv"');
  for (const [index, digit] of [..."123456"].entries())
    await page.getByLabel(`OTP digit ${index + 1}`).fill(digit);
  await page.getByRole("button", { name: "Verify OTP" }).click();
  await expect(
    page.getByRole("heading", { name: "Payment Successful" }),
  ).toBeVisible();
  await expect(page.getByText(/CST-PAY-\d{8}-[A-F0-9]{4}/)).toBeVisible();
  const afterPayment = await page.evaluate(
    () => localStorage.getItem("constat.purchase-requests.v1") ?? "",
  );
  expect(afterPayment).not.toContain("4111111111111111");
  expect(afterPayment).not.toContain('"cvv"');
  expect(afterPayment).not.toContain('"otp"');
  expect(afterPayment).toContain('"paymentStatus":"payment_successful"');
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Payment Successful" }),
  ).toBeVisible();
  await login(page);
  await page.goto("/purchase-requests");
  const row = page
    .locator("tbody tr")
    .filter({ hasText: "Build Right Constructions" });
  await expect(row).toContainText("Ravi Kumar");
  await expect(row).toContainText("Payment Successful");
  await row
    .getByLabel("Status for Build Right Constructions")
    .selectOption("contacted");
  await page.reload();
  await expect(
    row.getByLabel("Status for Build Right Constructions"),
  ).toHaveValue("contacted");
});
test("registered owner signs up, creates a company and creates a project", async ({
  page,
}) => {
  const suffix = Date.now().toString();
  const email = `phase2-owner-${suffix}@example.test`;
  const username = `phase2_owner_${suffix}`.slice(0, 40);
  await page.goto("/signup");
  await page.getByLabel("Full Name").fill("Phase Two Owner");
  await page.getByLabel("Email Address").fill(email);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: false }).first().fill("Test@1234");
  await page.getByLabel("Confirm Password").fill("Different1");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page.getByText("Passwords do not match.")).toBeVisible();
  await page.getByLabel("Confirm Password").fill("Test@1234");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page).toHaveURL(/onboarding\/company$/);
  await page.getByLabel("Company name").fill("Phase Two Construction");
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page).toHaveURL(/projects$/);
  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name").fill("Bridge Package");
  await dialog.getByLabel("Site name").fill("River Crossing");
  await dialog.getByLabel("Location").fill("Pune");
  await dialog.getByRole("button", { name: "Save site and continue" }).click();
  await expect(dialog.getByRole("heading", { name: "Continue checkout for Bridge Package" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Current project")).toContainText(
    "Bridge Package",
  );
  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/login$/);
  await login(page, email, "Test@1234");
  await expect(page.getByLabel("Current project")).toContainText(
    "Bridge Package",
  );
});
test("public and protected layouts fit phone, tablet and desktop", async ({
  page,
}) => {
  for (const width of [375, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/login", "/signup", "/buy", "/buy/payment"]) {
      await page.goto(path);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${path} at ${width}`,
      ).toBe(true);
    }
  }
  await login(page);
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      "/dashboard",
      "/my-sites",
      "/users",
      "/purchase-requests",
    ]) {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${path} at ${width}`,
      ).toBe(true);
    }
  }
});
