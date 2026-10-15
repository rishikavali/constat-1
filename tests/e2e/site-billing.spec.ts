import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

test("Add Site stays locked until exact server settlement, survives checkout cancellation, and opens after refresh", async ({ page }) => {
  const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("Disposable local API required");
  if (!/^http:\/\/(localhost|127\.0\.0\.1):3100$/.test(process.env.PLAYWRIGHT_TEST_BASE_URL ?? "")) throw new Error("Isolated local server required");
  const db = createClient(url.origin, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const suffix = Date.now().toString();
  const errors: string[] = [];
  page.on("pageerror", () => errors.push("pageerror"));
  page.on("response", response => { if (response.status() >= 500) errors.push(`HTTP ${response.status()}`); });
  page.on("console", message => { if (message.type() === "error") errors.push("console error"); });
  await page.route(/\/(auth|rest|storage)\/v1\//, async route => {
    if (!["localhost", "127.0.0.1"].includes(new URL(route.request().url()).hostname)) throw new Error("App is not local");
    await route.continue();
  });
  await page.goto("/signup");
  await page.getByLabel("Full Name").fill("Local Site Billing");
  await page.getByLabel("Email Address").fill(`site-${suffix}@example.test`);
  await page.getByLabel("Username").fill(`site_${suffix}`);
  await page.getByLabel("Password", { exact: false }).first().fill("LocalOnlyTest@1234");
  await page.getByLabel("Confirm Password").fill("LocalOnlyTest@1234");
  await page.getByRole("button", { name: "Create Account" }).click();
  await page.getByLabel("Company name").fill(`Billing test ${suffix}`);
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page).toHaveURL(/\/my-sites$/);
  await page.getByRole("button", { name: "Add Site", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name").fill(`Paid site ${suffix}`);
  await dialog.getByLabel("Site name").fill("New site");
  await dialog.getByLabel("Location").fill("Disposable local");
  await dialog.getByRole("button", { name: "Save site and continue" }).click();
  await expect(dialog.getByRole("heading", { name: `Continue checkout for Paid site ${suffix}` })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Test Razorpay checkout" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const subscriptionDialog = page.getByRole("dialog", { name: `Subscription — Paid site ${suffix}`, exact: true });
  const panel = page.getByRole("region", { name: `Subscription for Paid site ${suffix}`, exact: true });
  await expect(panel).toContainText("Pending payment — site locked");
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "This site is pending payment" })).toBeVisible();
  await page.goto("/my-sites");
  // Browser provider simulation only. No real provider POST or charge.
  let starts = 0;
  await page.route("**/api/razorpay/test-subscription", async route => {
    starts++;
    await route.fulfill({ json: { subscriptionId: "sub_LocalBrowser", keyId: "rzp_test_mock", siteCount: 1, amountPaise: 299900 } });
  });
  await page.evaluate(() => {
    window.Razorpay = class {
      options: { modal: { ondismiss: () => void } };
      constructor(options: { modal: { ondismiss: () => void } }) { this.options = options; }
      open() { this.options.modal.ondismiss(); }
    } as unknown as typeof window.Razorpay;
  });
  await panel.getByRole("button", { name: "Renew / payment options" }).click();
  await subscriptionDialog.getByRole("button", { name: "Test Razorpay checkout" }).click();
  await expect(subscriptionDialog.getByRole("button", { name: "Test Razorpay checkout" })).toBeEnabled();
  await subscriptionDialog.getByRole("button", { name: "Test Razorpay checkout" }).click();
  await expect(panel).toContainText("Pending payment — site locked");
  expect(starts).toBe(2);
  const { data: project, error } = await db.from("projects").select("*").eq("name", `Paid site ${suffix}`).single();
  if (error) throw new Error("Local project fixture unavailable");
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const r = await db.rpc(name, args); if (r.error) throw new Error(`Local RPC ${name}: ${r.error.code}`); return r.data;
  };
  const reservation = await rpc("reserve_razorpay_site_subscription", { target_organization: project.organization_id,
    actor: project.created_by, target_plan: "plan_LocalBrowser", target_project: project.id });
  const link = reservation.link;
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
  await expect(panel).toContainText("Payment verified", { timeout: 15000 });
  await page.reload();
  await expect(panel).toContainText("Payment verified");
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Site overview" })).toBeVisible();
  await page.goto("/my-sites");
  let cancellations = 0, recoveries = 0;
  await page.route("**/api/razorpay/test-site-management", async route => {
    const body = route.request().postDataJSON();
    expect(body.organizationId).toBe(project.organization_id); expect(body.projectId).toBe(project.id);
    if (body.action === "status") return route.fulfill({ json: { result: "status", subscriptionStatus: "active", cancellation: "none" } });
    if (body.action === "cancel") { cancellations++; return route.fulfill({ json: { result: "accepted" } }); }
    expect(body.action).toBe("recover"); recoveries++; return route.fulfill({ json: { result: "checked", verified: 1, more: false } });
  });
  await panel.getByRole("button", { name: "Manage subscription" }).click();
  await subscriptionDialog.getByRole("button", { name: "Recover missing payment updates" }).click();
  await expect(subscriptionDialog).toContainText("Payment records checked.");
  await subscriptionDialog.getByRole("button", { name: "Cancel at period end", exact: true }).click();
  expect(cancellations).toBe(0);
  await subscriptionDialog.getByRole("button", { name: "Confirm period-end cancellation" }).click();
  await expect(subscriptionDialog).toContainText("Cancellation accepted for the end of the paid period");
  await expect(panel).toContainText("Payment verified");
  expect(cancellations).toBe(1); expect(recoveries).toBe(1);
  // Replacement presentation: browser simulation only. Neither this response
  // nor a checkout dismiss can grant a period; SQL/route tests verify that gate.
  await page.route("**/rest/v1/rpc/project_test_entitlement_status", route => route.fulfill({ json: {
    status: "expired", effective_slots: 0, period_end: new Date(Date.now()-1000).toISOString(),
    subscription_status: "cancelled", requires_payment: true,
  } }));
  await page.route("**/api/razorpay/test-site-management", route => route.fulfill({ json: {
    result: "status", subscriptionStatus: "cancelled", cancellation: "accepted", replacementLinkId: link.id,
  } }));
  await page.reload();
  await expect(panel).toContainText("Paid period ended");
  await panel.getByRole("button", { name: "Renew / payment options" }).click();
  const previousStarts = starts;
  await subscriptionDialog.getByRole("button", { name: "Replace ended subscription" }).click();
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
  await expect(panel).toContainText("Paid period ended");
  // Default-off Live routes cannot reach a provider in this Test deployment.
  expect((await page.request.post("/api/razorpay/live-subscription", { data: {} })).status()).toBe(404);
  expect((await page.request.post("/api/razorpay/live-webhook", { data: {} })).status()).toBe(404);
  // UI responses are deliberately simulated; SQL tests prove the real gate.
  expect(errors).toEqual([]);
});
