import { expect, test } from "@playwright/test";

test("a new demo site has a sample start date and a usable Site standing range", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Site standing" })).toBeVisible();
  await page.goto("/my-sites");

  await page.getByRole("button", { name: "Add Site" }).click();
  await page.getByRole("textbox", { name: "Site name" }).fill("QA Start Date Site");
  await page.getByRole("textbox", { name: "Site location" }).fill("Sample Yard");
  await page.getByRole("button", { name: "Save record" }).click();

  const siteRow = page.getByRole("row", { name: /QA Start Date Site/ });
  await expect(siteRow).toContainText(/Sample · \d{1,2} \w+ \d{4}/);
  await page.getByRole("combobox", { name: "Current project" }).selectOption({ label: "QA Start Date Site — Sample Yard" });
  await expect(siteRow).toContainText("Current site");

  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: /Site standing date range: All time/ })).toBeVisible();
  await expect(page.getByText("The site's reporting start date is unavailable.")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /Site standing date range: All time/ })).toBeVisible();
});

test("a previously saved demo site without a start date can open Site standing", async ({ page }) => {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => {
    const key = "constat.database.v1";
    const saved = JSON.parse(window.localStorage.getItem(key) ?? "null");
    if (!saved?.projects?.[0]) throw new Error("Demo site fixture is missing.");
    saved.projects[0].startDate = "";
    window.localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.reload();
  await expect(page.getByRole("button", { name: /Site standing date range: All time/ })).toBeVisible();
  await expect(page.getByText("The site's reporting start date is unavailable.")).toHaveCount(0);
});
