import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

test("Add Site stays locked until settlement, refreshes payment, and renews only after expiry", async ({ page }) => {
  const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("Disposable local API required");
  if (!/^http:\/\/(localhost|127\.0\.0\.1):300[01]$/.test(process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000")) throw new Error("Isolated local server required");
  const db = createClient(url.origin, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const suffix = Date.now().toString();
  const errors: string[] = [];
  page.on("pageerror", () => errors.push("pageerror"));
  page.on("response", response => {
    if (response.status() >= 500 && !(response.status() === 503 && response.url().includes("/date-boundary")))
      errors.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`);
  });
  page.on("console", message => {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource:"))
      errors.push(`console: ${message.text()}`);
  });
  await page.route(/\/(auth|rest|storage)\/v1\//, async route => {
    if (!["localhost", "127.0.0.1"].includes(new URL(route.request().url()).hostname)) throw new Error("App is not local");
    await route.continue();
  });
  // The test's provider subscription IDs are synthetic; provider reads must
  // stay local from the first dialog render, before the later bound fixture.
  await page.route("**/api/razorpay/test-site-management", route => route.fulfill({ json: { result: "not_started" } }));
  await page.route("**/api/razorpay/test-payment-method", route => route.fulfill({ json: {
    result: "closed", restriction: "Current verified paid access is required.",
  } }));
  const email = `site-${suffix}@example.test`;
  const password = "LocalOnlyTest@1234";
  const organization = await db.from("organizations").insert({ name: `Billing test ${suffix}` }).select("id").single();
  expect(organization.error).toBeNull();
  expect((await db.from("employee_invitations").insert({
    organization_id: organization.data!.id, invitee_email: email,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  })).error).toBeNull();
  const owner = await db.auth.admin.createUser({
    email, password, user_metadata: { full_name: "Local Site Billing", username: `site_${suffix}` },
  });
  expect(owner.error).toBeNull();
  expect((await db.auth.admin.updateUserById(owner.data.user!.id, { email_confirm: true })).error).toBeNull();
  expect((await db.from("organization_memberships").insert({
    organization_id: organization.data!.id, profile_id: owner.data.user!.id, role: "super_admin", status: "approved",
    approved_at: new Date().toISOString(),
  })).error).toBeNull();
  const freeSite = await db.from("projects").insert({
    organization_id: organization.data!.id, name: "Existing free site", site_name: "Existing free site",
    location: "Disposable local", start_date: "2026-11-01", requires_payment: false,
    created_by: owner.data.user!.id,
  }).select("id").single();
  expect(freeSite.error).toBeNull();
  await page.goto("/login");
  await page.getByRole("textbox", { name: /Email Address/ }).fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/my-sites");
  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name").fill(`Paid site ${suffix}`);
  await dialog.getByLabel("Site location").fill("Disposable local");
  await dialog.getByRole("button", { name: "Save site and continue" }).click();
  await expect(dialog.getByRole("heading", { name: `Continue checkout for Paid site ${suffix}` })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Test Razorpay checkout" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const subscriptionDialog = page.getByRole("dialog", { name: `Subscription — Paid site ${suffix}`, exact: true });
  const panel = page.getByRole("row", { name: new RegExp(`Paid site ${suffix}`) });
  await expect(panel).toContainText("Payment pending — read-only");
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "This site is pending payment" })).toBeVisible();
  await page.goto("/my-sites");
  await page.getByLabel("Current project").first().selectOption(freeSite.data!.id);
  // Browser provider simulation only. No real provider POST or charge.
  let starts = 0;
  const startedProjectIds: string[] = [];
  await page.route("**/api/razorpay/test-subscription", async route => {
    starts++;
    startedProjectIds.push(route.request().postDataJSON().projectId);
    await route.fulfill({ json: { subscriptionId: "sub_LocalBrowser", keyId: "rzp_test_mock", siteCount: 1, amountPaise: 299900 } });
  });
  const descriptions: string[] = [];
  await page.exposeFunction("captureCheckoutDescription", (description: string) => { descriptions.push(description); });
  await page.evaluate(() => {
    window.Razorpay = class {
      options: { modal: { ondismiss: () => void } };
      constructor(options: { description: string; modal: { ondismiss: () => void } }) {
        this.options = options;
        (window as unknown as { captureCheckoutDescription: (description: string) => void }).captureCheckoutDescription(options.description);
      }
      open() { this.options.modal.ondismiss(); }
    } as unknown as typeof window.Razorpay;
  });
  await panel.getByRole("button", { name: `Manage site: Paid site ${suffix}` }).click();
  await page.getByRole("menuitem", { name: "Manage subscription" }).click();
  await subscriptionDialog.getByRole("button", { name: "Test Razorpay checkout" }).click();
  await expect(subscriptionDialog.getByRole("button", { name: "Test Razorpay checkout" })).toBeEnabled();
  await subscriptionDialog.getByRole("button", { name: "Test Razorpay checkout" }).click();
  await expect(subscriptionDialog).toContainText("Payment pending — read-only");
  expect(starts).toBe(2);
  await expect.poll(() => descriptions.length).toBe(2);
  expect(descriptions[0]).toContain(`Paid site ${suffix}`);
  expect(descriptions[0]).not.toContain("Existing free site");
  const { data: project, error } = await db.from("projects").select("*").eq("name", `Paid site ${suffix}`).single();
  if (error) throw new Error("Local project fixture unavailable");
  expect(startedProjectIds).toEqual([project.id, project.id]);
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const r = await db.rpc(name, args); if (r.error) throw new Error(`Local RPC ${name}: ${r.error.code}`); return r.data;
  };
  const reservation = await rpc("reserve_razorpay_site_subscription", { target_organization: project.organization_id,
    actor: project.created_by, target_plan: "plan_LocalBrowser", target_project: project.id });
  const link = reservation.link;
  // The local subscription below is intentionally synthetic. Keep its UI
  // provider reads synthetic too; no request for sub_Browser may hit Razorpay.
  await page.route("**/api/razorpay/test-site-management", async route => {
    const body = route.request().postDataJSON();
    expect(body.projectId).toBe(project.id);
    await route.fulfill({ json: { result: "status", subscriptionStatus: "active", cancellation: "none" } });
  });
  await page.route("**/api/razorpay/test-payment-method", async route => {
    const body = route.request().postDataJSON();
    expect(body.projectId).toBe(project.id);
    await route.fulfill({ json: { result: "closed", restriction: "Current verified paid access is required." } });
  });
  await rpc("bind_razorpay_test_subscription", { target_link: link.id, provider_subscription: `sub_Browser${suffix}` });
  const start = Math.floor(Date.now()/1000)-5, end = start+30*86400;
  const payment = `pay_Browser${suffix}`, invoice = `inv_Browser${suffix}`, event = `evt_Browser${suffix}`;
  await rpc("receive_razorpay_test_event", { provider_event: event, body_hash: "a".repeat(64), kind: "subscription.charged",
    provider_subscription: `sub_Browser${suffix}`, occurred: new Date().toISOString() });
  await rpc("finish_razorpay_test_event", { provider_event: event, body_hash: "a".repeat(64), outcome: "verified", target_link: link.id,
    provider_payment: payment, provider_invoice: invoice, paid_amount: 299900, period_from: new Date(start*1000).toISOString(), period_to: new Date(end*1000).toISOString() });
  const facts = { binding: { subscription: `sub_Browser${suffix}`, plan: link.plan_id, quantity: 1, company: link.organization_id,
    actor: link.created_by, link: link.id, sites_digest: createHash("sha256").update(project.id).digest("hex") },
    plan: { period: "monthly", interval: 1, amount: 299900, currency: "INR" },
    invoice: { id: invoice, subscription: `sub_Browser${suffix}`, payment, status: "paid", amount: 299900, paid: 299900, due: 0,
      currency: "INR", quantity: 1, unit_amount: 299900, line_type: "plan", line_count: 1, start, end },
    payment: { id: payment, invoice, amount: 299900, currency: "INR", status: "captured", captured: true, refunded: 0 }, subscription_status: "active" };
  await rpc("settle_razorpay_test_charge", { provider_payment: payment, facts, checked: new Date().toISOString() });
  await expect(subscriptionDialog).toContainText("Paid access ends", { timeout: 15000 });
  await page.reload();
  await expect(panel).toContainText("Active");
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Site standing" })).toBeVisible();
  await page.goto("/my-sites");
  let statusChecks = 0;
  await page.route("**/api/razorpay/test-site-management", async route => {
    const body = route.request().postDataJSON();
    expect(body.organizationId).toBe(project.organization_id); expect(body.projectId).toBe(project.id);
    expect(body.action).toBe("status"); statusChecks++;
    return route.fulfill({ json: { result: "status", subscriptionStatus: "active", cancellation: "none" } });
  });
  await page.route("**/api/razorpay/test-entitlement", route => route.fulfill({ json: { result: "checked" } }));
  await panel.getByRole("button", { name: `Manage site: Paid site ${suffix}` }).click();
  await page.getByRole("menuitem", { name: "Manage subscription" }).click();
  await expect.poll(() => statusChecks).toBeGreaterThan(0);
  await expect(subscriptionDialog).toContainText("Paid access ends");
  await expect(subscriptionDialog.getByRole("button", { name: "Renew site" })).toHaveCount(0);
  // Replacement presentation: browser simulation only. Neither this response
  // nor a checkout dismiss can grant a period; SQL/route tests verify that gate.
  await page.route("**/rest/v1/rpc/project_test_entitlement_status", route => route.fulfill({ json: {
    status: "expired", effective_slots: 0, period_end: new Date(Date.now()-1000).toISOString(),
    subscription_status: "cancelled", requires_payment: true,
  } }));
  await page.route("**/rest/v1/rpc/project_renewal_status", route => route.fulfill({ json: {
    projectId: project.id, completed: false, reopened: false, hasCompletion: false,
    periodEnd: null, requiresPayment: true, canTrack: false, renewalNeeded: true,
    accessReason: "no_current_period",
  } }));
  await page.route("**/api/razorpay/test-site-management", route => route.fulfill({ json: {
    result: "status", subscriptionStatus: "cancelled", cancellation: "accepted", replacementLinkId: link.id,
  } }));
  await page.reload();
  await expect(panel).toContainText("Expired — read-only");
  await panel.getByRole("button", { name: `Manage site: Paid site ${suffix}` }).click();
  await page.getByRole("menuitem", { name: "Manage subscription" }).click();
  const previousStarts = starts;
  await subscriptionDialog.getByRole("button", { name: "Renew site" }).click();
  expect(starts).toBe(previousStarts);
  await page.route("**/api/razorpay/test-subscription", async route => {
    expect(route.request().postDataJSON()).toEqual({ organizationId: project.organization_id, projectId: project.id, replaceLinkId: link.id });
    starts++;
    await route.fulfill({ json: { subscriptionId: "sub_ReplacementMock", keyId: "rzp_test_mock", siteCount: 1, amountPaise: 299900 } });
  });
  await page.evaluate(() => { window.Razorpay = class {
    constructor(private options: { modal: { ondismiss: () => void } }) {}
    open() { this.options.modal.ondismiss(); }
  } as unknown as typeof window.Razorpay; });
  await subscriptionDialog.getByRole("button", { name: "Test Razorpay checkout" }).click();
  await expect(subscriptionDialog.getByRole("button", { name: "Test Razorpay checkout" })).toBeEnabled();
  expect(starts).toBe(previousStarts+1);
  await expect(subscriptionDialog).toContainText("Expired — read-only");
  // The replacement is now bound but the checkout was dismissed. Reopening,
  // reloading and a new intent must keep using this exact subscription.
  await page.route("**/api/razorpay/test-site-management", route => route.fulfill({ json: {
    result: "status", subscriptionStatus: "created", cancellation: "none",
  } }));
  await page.route("**/api/razorpay/test-subscription", async route => {
    expect(route.request().postDataJSON()).toEqual({ organizationId: project.organization_id, projectId: project.id });
    starts++;
    await route.fulfill({ json: { subscriptionId: "sub_ReplacementMock", keyId: "rzp_test_mock", siteCount: 1, amountPaise: 299900 } });
  });
  await page.reload();
  await panel.getByRole("button", { name: `Manage site: Paid site ${suffix}` }).click();
  await page.getByRole("menuitem", { name: "Manage subscription" }).click();
  await expect(subscriptionDialog.getByRole("button", { name: "Continue payment" })).toBeVisible();
  await expect(subscriptionDialog.getByRole("button", { name: "Test Razorpay checkout" })).toHaveCount(0);
  await page.evaluate(() => { window.Razorpay = class {
    constructor(private options: { modal: { ondismiss: () => void } }) {}
    open() { this.options.modal.ondismiss(); }
  } as unknown as typeof window.Razorpay; });
  await subscriptionDialog.getByRole("button", { name: "Continue payment" }).click();
  await expect(subscriptionDialog.getByRole("button", { name: "Continue payment" })).toBeEnabled();
  expect(starts).toBe(previousStarts+2);
  await subscriptionDialog.getByRole("button", { name: "Close" }).click();
  await panel.getByRole("button", { name: `Manage site: Paid site ${suffix}` }).click();
  await page.getByRole("menuitem", { name: "Manage subscription" }).click();
  await expect(subscriptionDialog.getByRole("button", { name: "Continue payment" })).toBeVisible();
  await page.reload();
  await panel.getByRole("button", { name: `Manage site: Paid site ${suffix}` }).click();
  await page.getByRole("menuitem", { name: "Manage subscription" }).click();
  await expect(subscriptionDialog.getByRole("button", { name: "Continue payment" })).toBeVisible();
  await page.route("**/api/razorpay/test-site-management", route => route.fulfill({ json: {
    result: "status", subscriptionStatus: "authenticated", cancellation: "none",
  } }));
  await page.reload();
  await panel.getByRole("button", { name: `Manage site: Paid site ${suffix}` }).click();
  await page.getByRole("menuitem", { name: "Manage subscription" }).click();
  await expect(subscriptionDialog).toContainText("first monthly payment is not yet verified");
  await expect(subscriptionDialog.getByRole("button", { name: "Continue payment" })).toHaveCount(0);
  // Default-off Live routes cannot reach a provider in this Test deployment.
  expect((await page.request.post("/api/razorpay/live-subscription", { data: {} })).status()).toBe(404);
  expect((await page.request.post("/api/razorpay/live-webhook", { data: {} })).status()).toBe(404);
  // UI responses are deliberately simulated; SQL tests prove the real gate.
  expect(errors).toEqual([]);
});
