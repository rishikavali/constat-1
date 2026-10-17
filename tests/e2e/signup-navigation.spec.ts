import { expect, test } from "@playwright/test";

test("signup choices navigate to the owner checkout and dedicated Employee form", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose how to join ConStat");
  await expect(page.getByLabel("Full Name")).toHaveCount(0);

  await page.getByRole("link", { name: "Start a company" }).click();
  await expect(page).toHaveURL(/\/subscribe$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/signup$/);

  const employeeLink = page.getByRole("link", { name: "Join as an Employee" });
  await employeeLink.focus();
  await expect(employeeLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/signup\/employee$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Join as an Employee");
  await expect(page.getByLabel("Full Name")).toBeVisible();
  await expect(page.getByLabel("Email Address")).toBeVisible();
  await expect(page.getByLabel("Username")).toBeVisible();
  await expect(page.getByLabel("Confirm Password")).toBeVisible();
  await expect(page.getByText(/valid invitation must match your signup email/i)).toBeVisible();
  await expect(page.getByRole("link", { name: "Login" })).toHaveAttribute("href", "/login");

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Join as an Employee");
  await page.goBack();
  await expect(page).toHaveURL(/\/signup$/);
});

test("Employee route loads directly, preserves invitation parameters, and fits mobile", async ({ page }) => {
  await page.goto("/signup?invitation=sample-code&email=invitee%40example.test");
  await page.getByRole("link", { name: "Join as an Employee" }).click();
  await expect(page).toHaveURL(/\/signup\/employee\?invitation=sample-code&email=invitee%40example\.test$/);
  await page.getByRole("link", { name: "Back to signup options" }).click();
  await expect(page).toHaveURL(/\/signup\?invitation=sample-code&email=invitee%40example\.test$/);

  await page.goto("/signup/employee?invitation=sample-code");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Join as an Employee");
  await expect(page.getByRole("button", { name: "Create Employee account" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
