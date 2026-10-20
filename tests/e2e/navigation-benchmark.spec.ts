import { test, expect, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { demoAccounts } from "../../src/lib/auth-seed";

type Result = {
  route: string;
  visit: "first" | "repeat";
  feedbackMs: number | null;
  usableMs: number | null;
  requests: number;
  requestTypes: Record<string, number>;
  documentRequests: number;
  sameDocument: boolean;
  sidebarPreserved: boolean;
};

async function measure(page: Page, href: string, heading: string, visit: Result["visit"]): Promise<Result> {
  const link = page.locator(`nav a[href="${href}"]`);
  const collapsible = link.locator('xpath=ancestor::div[contains(@class,"nav-group-collapsible")][1]');
  if (await collapsible.count() && await collapsible.locator(".nav-group-content").getAttribute("aria-hidden") === "true") {
    await collapsible.locator(".nav-group-toggle").click();
  }
  await link.scrollIntoViewIfNeeded();
  const sidebar = await page.locator("aside.sidebar").elementHandle();
  const requests: string[] = [];
  const types: Record<string, number> = {};
  let collecting = true;
  const onRequest = (request: import("@playwright/test").Request) => {
    if (!collecting) return;
    requests.push(request.url());
    types[request.resourceType()] = (types[request.resourceType()] ?? 0) + 1;
  };
  page.on("request", onRequest);
  await page.evaluate(({ href, heading }) => {
    const w = window as typeof window & { __navProbe?: { start: number | null; feedback: number | null; usable: number | null } };
    const probe = { start: null as number | null, feedback: null as number | null, usable: null as number | null };
    w.__navProbe = probe;
    document.addEventListener("click", (event) => {
      const link = (event.target as Element).closest("a[href]");
      if (link?.getAttribute("href") !== href) return;
      probe.start = performance.now();
      const sample = () => {
        const destination = document.querySelector(`nav a[href="${CSS.escape(href)}"]`);
        if (probe.feedback === null && (destination?.getAttribute("aria-current") === "page" || destination?.getAttribute("data-nav-pending") === "true")) {
          probe.feedback = performance.now();
        }
        const main = document.querySelector("#main-content");
        const title = main?.querySelector("h1")?.textContent?.trim();
        const loading = main?.querySelector(".panel.loading, .loading[role=status]");
        const blocked = main?.textContent?.includes("Checking site access…");
        if (probe.usable === null && title === heading && !loading && !blocked) probe.usable = performance.now();
        if (probe.feedback === null || probe.usable === null) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }, { capture: true, once: true });
  }, { href, heading });
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${href.replaceAll("/", "\\/")}$`));
  await page.waitForFunction(() => (window as typeof window & { __navProbe?: { usable: number | null } }).__navProbe?.usable !== null, null, { timeout: 15_000 });
  await page.waitForTimeout(350);
  collecting = false;
  page.off("request", onRequest);
  const probe = await page.evaluate(() => (window as typeof window & { __navProbe?: { start: number | null; feedback: number | null; usable: number | null } }).__navProbe);
  return {
    route: href,
    visit,
    feedbackMs: probe?.start !== null && probe?.feedback !== null ? Math.round(probe!.feedback! - probe!.start!) : null,
    usableMs: probe?.start !== null && probe?.usable !== null ? Math.round(probe!.usable! - probe!.start!) : null,
    requests: requests.length,
    requestTypes: types,
    documentRequests: types.document ?? 0,
    sameDocument: !!probe,
    sidebarPreserved: sidebar ? await sidebar.evaluate((element) => element.isConnected) : false,
  };
}

test("measure sidebar navigation", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  if (process.env.NAV_BENCH_REDUCED_MOTION === "1") await page.emulateMedia({ reducedMotion: "reduce" });
  const admin = demoAccounts.find((account) => account.role === "super_admin")!;
  await page.goto("/demo-login?next=/help");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/help$/);
  const groupLink = page.locator('nav a.nav-group-page-link[href^="/tracking-groups/"]').first();
  const groupHref = await groupLink.getAttribute("href");
  const groupHeading = (await groupLink.innerText()).trim();
  if (!groupHref) throw new Error("No tracking group in the existing demo fixture");
  const group = groupLink.locator("xpath=../..");
  await group.locator(".nav-group-toggle").click();
  const metricLink = group.locator('a.nav-link[href]:not([href^="/tracking-groups/"])').first();
  const metricHref = await metricLink.getAttribute("href");
  const metricHeading = (await metricLink.innerText()).trim();
  if (!metricHref) throw new Error("No metric in the existing demo fixture");
  const routes = [
    ["/dashboard", "Site overview"],
    ["/my-sites", "My Sites"],
    [groupHref, groupHeading],
    [metricHref, metricHeading],
  ] as const;
  const results: Result[] = [];
  for (const visit of ["first", "repeat"] as const) {
    for (const [href, heading] of routes) results.push(await measure(page, href, heading, visit));
  }
  for (const result of results) {
    expect(result.feedbackMs, `${result.route} should respond visibly`).not.toBeNull();
    expect(result.usableMs, `${result.route} should become usable`).not.toBeNull();
    expect(result.documentRequests, `${result.route} should stay client-side`).toBe(0);
    expect(result.sidebarPreserved, `${result.route} should retain the sidebar`).toBe(true);
    expect(result.sameDocument, `${result.route} should retain the document`).toBe(true);
  }
  const output = process.env.NAV_BENCH_OUTPUT;
  if (output) writeFileSync(output, JSON.stringify({ baseURL: process.env.PLAYWRIGHT_TEST_BASE_URL, viewport: "1440x900", routes, results }, null, 2));
  console.log(JSON.stringify(results));
});

test("mobile sidebar and browser history keep the workspace usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const admin = demoAccounts.find((account) => account.role === "super_admin")!;
  await page.goto("/demo-login?next=/dashboard");
  await page.getByLabel("Email Address").fill(admin.email);
  await page.locator('input[name="password"]').fill(admin.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Site overview" })).toBeVisible();

  const sidebar = await page.locator("aside.sidebar").elementHandle();
  await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  await page.locator('nav a[href^="/tracking-groups/"]').first().click();
  await expect(page).toHaveURL(/\/tracking-groups\//);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("aside.sidebar")).not.toHaveClass(/is-open/);
  expect(await sidebar?.evaluate((element) => element.isConnected)).toBe(true);

  await page.goBack();
  await expect(page.getByRole("heading", { name: "Site overview" })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/tracking-groups\//);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await sidebar?.evaluate((element) => element.isConnected)).toBe(true);

  await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("link", { name: "My Sites", exact: true }).click();
  await expect(page).toHaveTitle("My Sites — ConStat");
  await expect(page.getByRole("heading", { name: "My Sites", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "My Sites", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
