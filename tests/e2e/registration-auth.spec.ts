import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { inspectRegistrationPayment, registrationLink } from "@/lib/registration";
import { subscriptionNotes } from "@/lib/razorpay/charge-evidence";
import type { RegistrationCheckout } from "@/lib/supabase/registration.types";
import * as fixture from "../fixtures/razorpay";
import { localDatabaseContainer, requireDisposableLocalTarget } from "./disposable-local-target";

// Real GoTrue requests and database commits, synthetic payment provider only.
function localClients() {
  const api = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  requireDisposableLocalTarget(api, new URL(process.env.PLAYWRIGHT_TEST_BASE_URL!));
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  return {
    admin: createClient(api.origin, process.env.SUPABASE_SERVICE_ROLE_KEY!, options),
    client: () => createClient(api.origin, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, options),
    container: localDatabaseContainer(api),
  };
}

// Validate a local confirmation token through Auth without accessing a real inbox.
async function confirm(admin: SupabaseClient, client: SupabaseClient, email: string, actor: string) {
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  expect(link.error).toBeNull();
  const verified = await client.auth.verifyOtp({
    token_hash: link.data.properties!.hashed_token, type: "email",
  });
  expect(verified.error).toBeNull();
  expect(verified.data.user?.id).toBe(actor);
  expect(verified.data.user?.email_confirmed_at).toBeTruthy();
}

// The other INSERT triggers run before the deferred constraint. Neither their
// writes nor the Auth identity may survive a rejected transaction.
function expectRollback(container: string, id: string) {
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  const rows = execFileSync("docker", ["exec", container, "psql", "-XAt", "-U", "postgres", "-d", "postgres",
    "-c", `select (select count(*) from auth.users where id='${id}'),
      (select count(*) from auth.identities where user_id='${id}'),
      (select count(*) from public.profiles where id='${id}'),
      (select count(*) from private.auth_actor_history where id='${id}')`], { encoding: "utf8" });
  expect(rows.trim()).toBe("0|0|0|0");
}

function paidProvider(checkout: RegistrationCheckout) {
  const suffix = checkout.id.replaceAll("-", "");
  // Anchor the synthetic billing period to the database clock, as Docker
  // and the host can disagree about which second the reservation began.
  const start = Math.floor(Date.parse(checkout.created_at) / 1000);
  const end = start + 30 * 86400;
  const subscription = { ...fixture.subscription, id: checkout.subscription_id!,
    created_at: start, current_start: start, current_end: end, charge_at: end,
    notes: subscriptionNotes(registrationLink(checkout)) };
  const payment = { ...fixture.payment, id: "pay_" + suffix, invoice_id: "inv_" + suffix };
  const invoice = { ...fixture.invoice, id: payment.invoice_id, payment_id: payment.id,
    subscription_id: subscription.id, billing_start: start, billing_end: end };
  return { subscription: async () => subscription, plan: async () => fixture.plan,
    invoice: async () => invoice, invoices: async () => ({ items: [invoice] }), payment: async () => payment };
}

for (const deleted of [false, true]) {
test(`paid signup claims its original payment exactly once after ${deleted ? "Auth deletion" : "interruption"}`, async () => {
  const { admin, container, client } = localClients();
  const id = crypto.randomUUID();
  const email = `owner-${id}@example.test`;
  const target = { target_checkout: id };
  const subscription = "sub_" + id.replaceAll("-", "");
  const { data: reservation } = await admin.rpc("reserve_registration_checkout", {
    request_id: id, customer_email: email, company: "Auth QA", site: "Auth Site",
    site_location: "Local", starts: null, payment_mode: "test", target_plan: fixture.plan.id, existing_actor: null,
  }).throwOnError();
  await admin.rpc("bind_registration_checkout", { ...target, provider_subscription: subscription }).throwOnError();
  const checkout: RegistrationCheckout = { ...reservation.checkout, subscription_id: subscription };
  let actor = checkout.actor_id;
  const auth = { id: actor, email, password: `Local-${id}-Qa1!`, email_confirm: false,
    app_metadata: { constat_registration: id } };
  const provider = paidProvider(checkout);
  const verify = async () => {
    const { data } = await admin.from("registration_checkouts").select().eq("id", id).single().throwOnError();
    const result = await inspectRegistrationPayment(data, provider);
    if (result.state !== "paid") throw new Error(`Unexpected payment state: ${result.state}`);
    const evidence = { ...target, facts: result.facts, checked: result.checked };
    await admin.rpc("verify_registration_payment", evidence).throwOnError();
    return evidence;
  };
  const begin = async () => (await admin.rpc("begin_registration_account", target).throwOnError()).data;
  const reject = async (overrides: Partial<typeof auth>) => {
    const { error } = await admin.auth.admin.createUser({ ...auth, ...overrides });
    expect(error?.status).toBe(500);
    expectRollback(container, overrides.id ?? actor);
  };

  await reject({}); // reservation alone is insufficient
  await verify();
  expect(await begin()).toBe(true);
  await reject({ app_metadata: undefined });
  await reject({ app_metadata: { constat_registration: crypto.randomUUID() } });
  await reject({ id: crypto.randomUUID() });
  await reject({ email: `wrong-${id}@example.test` });
  await reject({ email_confirm: true });
  expect((await admin.auth.admin.getUserById(actor)).error?.code).toBe("user_not_found");

  await verify();
  expect(await begin()).toBe(true);
  const created = await admin.auth.admin.createUser(auth);
  expect(created.error).toBeNull();
  expect(created.data.user?.id).toBe(actor);
  expect(created.data.user?.app_metadata.constat_registration).toBe(id);
  expect(created.data.user?.email_confirmed_at).toBeFalsy();
  expect(await begin()).toBe(false); // retry after a lost successful response
  const step = async () => (await admin.rpc("registration_account_step", target).throwOnError()).data;
  expect(await step()).toBe("confirm");
  if (deleted) {
    // Disposable GoTrue only. Leave the paid reservation and actor tombstone intact.
    const original = actor;
    expect((await admin.auth.admin.deleteUser(original)).error).toBeNull();
    expect(await step()).toBe("recover");
    expect((await admin.rpc("begin_registration_account", target)).error?.code).toBe("42501");
    const token = { token_digest: "a".repeat(64), target_plan: fixture.plan.id };
    const request = () => admin.rpc("issue_registration_recovery", { ...token, customer_email: email }).throwOnError();
    const redeem = (args = token) => admin.rpc("consume_registration_recovery", args).throwOnError();
    expect((await request()).data).toBe(true);
    expect((await request()).data).toBe(false);
    expect((await redeem({ ...token, target_plan: "plan_Other" })).data).toBeNull();
    expect((await redeem({ ...token, token_digest: "b".repeat(64) })).data).toBeNull();
    const results = await Promise.all([redeem(), redeem()]);
    const accepted = results.map(result => result.data).filter(Boolean);
    expect(accepted).toHaveLength(1);
    actor = accepted[0];
    expect(actor).not.toBe(original);
    expect((await redeem()).data).toBeNull();
    expect(await step()).toBe("setup");
    await verify();
    expect(await begin()).toBe(true);
    const replacement = await admin.auth.admin.createUser({ ...auth, id: actor });
    expect(replacement.error).toBeNull();
    expect(replacement.data.user?.email_confirmed_at).toBeFalsy();
    expect(await step()).toBe("confirm");
    expect((await client().auth.resend({ type: "signup", email })).error).toBeNull();
    const rows = execFileSync("docker", ["exec", container, "psql", "-XAt", "-U", "postgres", "-d", "postgres",
      "-c", `select count(*) from private.auth_actor_history where id='${original}' and deleted_at is not null`], {encoding:"utf8"});
    expect(rows.trim()).toBe("1");
  }
  const unconfirmed = await admin.rpc("claim_registration_checkout", { ...await verify(), actor });
  expect(unconfirmed.error?.code).toBe("42501");
  await confirm(admin, client(), email, actor);
  expect(await step()).toBe("login");
  const evidence = await verify();
  const claim = () => admin.rpc("claim_registration_checkout", { ...evidence, actor }).throwOnError();
  const results = await Promise.all([claim(), claim()]);
  expect(results.map(r => r.data.alreadyClaimed).sort()).toEqual([false, true]);
  expect(await step()).toBe("login");
  const { data: binding } = await admin.from("razorpay_test_subscriptions")
    .select("created_by,subscription_id").eq("id",checkout.link_id).single().throwOnError();
  expect(binding).toEqual({ created_by: checkout.actor_id, subscription_id: subscription });
  for (const [table, field, value] of [
    ["organization_memberships", "profile_id", actor], ["projects", "organization_id", checkout.organization_id],
    ["razorpay_test_subscriptions", "subscription_id", subscription],
    ["razorpay_test_charges", "payment_id", (await provider.payment()).id],
    ["razorpay_test_entitlement_periods", "link_id", checkout.link_id],
  ]) {
    const { count } = await admin.from(table).select("*", { head: true, count: "exact" }).eq(field, value).throwOnError();
    expect(count, table).toBe(1);
  }
});

}

test("an invited Employee can sign up, confirm and accept only the matching invitation", async () => {
  const { admin, client, container } = localClients();
  const id = crypto.randomUUID();
  const email = `invited-${id}@example.test`;
  const password = `Local-${id}-Qa1!`;
  const { data: org } = await admin.from("organizations").insert({ name: "Invitation QA" }).select().single().throwOnError();
  const { data: invitation } = await admin.from("employee_invitations").insert({
    organization_id: org.id, invitee_email: email, expires_at: new Date(Date.now() + 86400000).toISOString(),
  }).select().single().throwOnError();
  const denied = await admin.auth.admin.createUser({ id, email: `other-${id}@example.test`, password });
  expect(denied.error?.status).toBe(500);
  expectRollback(container, id);
  const employee = client();
  const signup = await employee.auth.signUp({ email, password });
  expect(signup.error).toBeNull();
  expect(signup.data.user?.email_confirmed_at).toBeFalsy();
  const employeeId = signup.data.user!.id;
  await confirm(admin, employee, email, employeeId);
  const { data: membership } = await employee.rpc("accept_employee_invitation", { invitation_code: invitation.id }).throwOnError();
  const { data } = await admin.from("organization_memberships").select("profile_id,role,status")
    .eq("id", membership).single().throwOnError();
  expect(data).toEqual({ profile_id: employeeId, role: "employee", status: "pending" });
});
