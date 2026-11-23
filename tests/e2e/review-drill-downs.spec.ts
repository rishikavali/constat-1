import { expect, test } from "@playwright/test";
import { reportingDateTrigger } from "./helpers";

for (const preset of ["7 days", "All time", "30 days", "Custom"] as const) {
  test(`Dashboard attendance drill-down preserves ${preset}`, async ({ page }) => {
    await page.goto("/demo-login");
    await page.getByRole("button", { name: "Explore as Super Admin" }).click();
    const standing = page.getByRole("button", { name: /^Site standing date range:/ });
    await standing.click();
    await page.getByRole("menuitem", { name: preset, exact: true }).click();
    if (preset === "Custom") {
      const dialog = page.getByRole("dialog");
      const from = dialog.getByLabel("From", { exact: true });
      const to = dialog.getByLabel("To", { exact: true });
      await from.fill(await to.inputValue());
      await dialog.getByRole("button", { name: "Apply" }).click();
    }
    const standingLabel = await standing.getAttribute("aria-label");
    const dailyDate = await page.getByLabel("Choose report date").inputValue();
    await page.locator(".dashboard-standing-results").getByRole("link", { name: /Employees present/ }).click();
    await expect(reportingDateTrigger(page)).toHaveAccessibleName(standingLabel!.replace("Site standing date range", "Date range"));
    await page.goBack();
    await expect(standing).toHaveAttribute("aria-label", standingLabel!);
    await expect(page.getByLabel("Choose report date")).toHaveValue(dailyDate);
  });
}
