import { type Locator, type Page, expect } from "@playwright/test";
export async function login(
  page: Page,
  identifier = "superadmin",
  password = "Admin@123",
  target?: string,
) {
  const demoRole = ["superadmin", "admin@constat.in"].includes(identifier)
    ? "Super Admin"
    : ["siteemployee", "employee@constat.in"].includes(identifier)
      ? "Employee"
      : null;
  await page.goto(demoRole ? "/demo-login" : "/login");
  if (!new URL(page.url()).pathname.startsWith(demoRole ? "/demo-login" : "/login")) {
    await page.getByRole("button", { name: "Open account menu" }).click();
    await page.getByRole("button", { name: "Logout", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto(demoRole ? "/demo-login" : "/login");
  }
  if (demoRole) {
    await page.getByRole("button", { name: `Explore as ${demoRole}` }).click();
  } else {
    await page.getByRole("textbox", { name: /Email Address/ }).fill(identifier);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Login", exact: true }).click();
  }
  const destination = target ?? (demoRole === "Employee" ? "/on-site" : "/dashboard");
  await expect(page).toHaveURL(new RegExp(`${destination}$`));
  if (destination === "/dashboard") {
    await expect(page.getByRole("heading", { name: "Site standing" })).toBeVisible();
  }
}

export function reportingDateTrigger(page: Page) {
  return page.locator(".register-date-control").getByRole("button", { name: /date range:/i });
}

export async function setReportingPreset(page: Page, preset: "Today" | "7 days" | "30 days" | "All time" | "Custom") {
  await reportingDateTrigger(page).click();
  await page.getByRole("menuitem", { name: preset, exact: true }).click();
  return preset === "Custom" ? page.getByRole("dialog", { name: "Custom date range" }) : null;
}

export async function openWorkEntry(page: Page, item: string) {
  await page.getByRole("button", { name: "Add entry", exact: true }).first().click();
  const form = page.getByRole("dialog", { name: `Add ${item} entry`, exact: true });
  const chooser = page.getByRole("dialog", { name: "Choose a work item to record" });
  await expect(form.or(chooser)).toBeVisible();
  if (await chooser.isVisible()) {
    await chooser.getByRole("combobox", { name: /Work item/ }).click();
    await chooser.getByRole("listbox", { name: /Work item/ }).getByRole("option", { name: item, exact: true }).click();
    await chooser.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await expect(form).toBeVisible();
  return form;
}

export async function addWorkItem(page: Page, name: string, unit: string, custom = false) {
  await page.getByRole("tab", { name: "Work items", exact: true }).click();
  await page.getByRole("button", { name: "Add work item", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Add work item", exact: true });
  await form.getByRole("textbox", { name: /Work item name/ }).fill(name);
  await form.getByRole("combobox", { name: /^Unit/ }).selectOption(custom ? "custom" : unit);
  if (custom) await form.getByRole("textbox", { name: /Custom unit/ }).fill(unit);
  await form.getByRole("button", { name: "Add work item", exact: true }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole("button", { name: `Edit ${name}`, exact: true })).toHaveCount(1);
  await page.getByRole("tab", { name: "Entries", exact: true }).click();
}

export function trackingPermissionControl(scope: Page | Locator, label: string) {
  const name = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return scope.getByRole("button", { name: new RegExp("^" + name + " access, ") });
}

export async function setTrackingPermission(scope: Page | Locator, label: string, level: "No access" | "View only" | "View & edit") {
  const control = trackingPermissionControl(scope, label);
  await expect(control).toBeEnabled();
  const status = control.locator(".tracking-access-permission-status");
  for (let i = 0; i < 3 && await status.textContent() !== level; i++) {
    await control.click();
  }
  await expect(status).toHaveText(level);
}
