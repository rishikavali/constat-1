import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { TestSubscriptionLink, TestWebhookEvent, RazorpayTestFunctions } from "@/lib/supabase/razorpay-test.types";
import type { TestEntitlementStore } from "./entitlement";
import type { RecoveryStore } from "./recovery";
import type { CancellationStore } from "./management";

export type Reservation = { created: boolean; link: TestSubscriptionLink };
export type ReceiveEvent = RazorpayTestFunctions["receive_razorpay_test_event"]["Args"];
export type FinishEvent = RazorpayTestFunctions["finish_razorpay_test_event"]["Args"];
export interface TestBillingStore {
  get(linkId: string): Promise<TestSubscriptionLink | null>;
  replace(linkId: string, actor: string, facts: import("@/lib/supabase/database.types").Json, checked: string): Promise<Reservation>;
  reserve(organizationId: string, userId: string, planId: string, projectId: string): Promise<Reservation>;
  bind(linkId: string, subscriptionId: string): Promise<void>;
  find(subscriptionId: string): Promise<TestSubscriptionLink | null>;
  receive(event: ReceiveEvent): Promise<TestWebhookEvent>;
  finish(event: FinishEvent): Promise<string>;
}

/** Never use cookies or export this client to the browser. */
function backendClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Test billing backend is not configured.");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function testBillingStore(): TestBillingStore {
  const db = backendClient();
  return {
    async get(linkId) {
      const { data, error } = await db.from("razorpay_test_subscriptions").select("*").eq("id", linkId).maybeSingle();
      if (error) throw new Error("Checkout binding unavailable.");
      return data;
    },
    async replace(linkId, actor, facts, checked) {
      const { data, error } = await db.rpc("replace_razorpay_test_subscription", { target_link: linkId, actor, facts, checked });
      if (error || !data) throw new Error("Subscription replacement requires review.");
      return data as unknown as Reservation;
    },
    async reserve(organizationId, userId, planId, projectId) {
      const { data, error } = await db.rpc("reserve_razorpay_site_subscription", {
        target_organization: organizationId, actor: userId, target_plan: planId, target_project: projectId,
      });
      if (error || !data) throw new Error("Durable checkout reservation unavailable.");
      return data as unknown as Reservation;
    },
    async bind(linkId, subscriptionId) {
      const { error } = await db.rpc("bind_razorpay_test_subscription", { target_link: linkId, provider_subscription: subscriptionId });
      if (error) throw new Error("Durable subscription binding unavailable.");
    },
    async find(subscriptionId) {
      const { data, error } = await db.from("razorpay_test_subscriptions").select("*")
        .eq("subscription_id", subscriptionId).maybeSingle();
      if (error) throw new Error("Durable subscription lookup unavailable.");
      return data;
    },
    async receive(event) {
      const { data, error } = await db.rpc("receive_razorpay_test_event", event);
      if (error || !data) throw new Error("Webhook receipt unavailable.");
      return data as unknown as TestWebhookEvent;
    },
    async finish(event) {
      const { data, error } = await db.rpc("finish_razorpay_test_event", event);
      if (error) throw new Error("Webhook result unavailable.");
      return data;
    },
  };
}

export function testEntitlementStore(): TestEntitlementStore {
  const db = backendClient();
  return {
    async charge(paymentId) {
      const { data, error } = await db.from("razorpay_test_charges").select("*").eq("payment_id", paymentId).maybeSingle();
      if (error) throw new Error("Charge evidence unavailable.");
      return data;
    },
    async link(linkId) {
      const { data, error } = await db.from("razorpay_test_subscriptions").select("*").eq("id", linkId).maybeSingle();
      if (error) throw new Error("Checkout binding unavailable.");
      return data;
    },
    async latestCharge(subscriptionId) {
      const { data: link, error } = await db.from("razorpay_test_subscriptions").select("id")
        .eq("subscription_id", subscriptionId).maybeSingle();
      if (error) throw new Error("Checkout binding unavailable.");
      if (!link) return null;
      const { data, error: chargeError } = await db.from("razorpay_test_charges").select("*")
        .eq("link_id", link.id).order("period_end", { ascending: false }).limit(1).maybeSingle();
      if (chargeError) throw new Error("Charge evidence unavailable.");
      return data;
    },
    async settle(paymentId, facts, checkedAt) {
      const { data, error } = await db.rpc("settle_razorpay_test_charge", {
        provider_payment: paymentId, facts, checked: checkedAt,
      });
      if (error) throw new Error("Test entitlement reconciliation requires review.");
      return data;
    },
  };
}

export async function testSiteCharge(organizationId: string, projectId: string) {
  const { data, error } = await backendClient().from("razorpay_test_subscriptions")
    .select("subscription_id").eq("organization_id", organizationId).contains("project_ids", [projectId]).is("superseded_at", null).maybeSingle();
  if (error) throw new Error("Site binding unavailable.");
  return data?.subscription_id ? testEntitlementStore().latestCharge(data.subscription_id) : null;
}

export async function testSiteLink(organizationId: string, projectId: string) {
  const { data, error } = await backendClient().from("razorpay_test_subscriptions").select("*")
    .eq("organization_id", organizationId).contains("project_ids", [projectId]).is("superseded_at", null).maybeSingle();
  if (error) throw new Error("Site subscription unavailable.");
  return data;
}

export function recoveryStore(): RecoveryStore {
  const db = backendClient();
  return {
    async claim(linkId) {
      const { data, error } = await db.rpc("claim_razorpay_test_reconciliation", { target_link: linkId });
      if (error) throw new Error("Reconciliation lease unavailable.");
      return data as { lease: string; cursor: number } | null;
    },
    async finish(linkId, lease, cursor, succeeded) {
      const { error } = await db.rpc("finish_razorpay_test_reconciliation", { target_link: linkId, lease, next_cursor: cursor, succeeded });
      if (error) throw new Error("Reconciliation receipt unavailable.");
    },
    async recover(linkId, facts, checked) {
      const { data, error } = await db.rpc("recover_razorpay_test_charge", { target_link: linkId, facts, checked });
      if (error) throw new Error("API recovery requires review.");
      return data;
    },
  };
}

export function cancellationStore(): CancellationStore {
  const db = backendClient();
  return {
    async request(linkId, actor) {
      const { data, error } = await db.rpc("request_razorpay_test_cancellation", { target_link: linkId, actor });
      if (error) throw new Error("Cancellation request unavailable.");
      return data;
    },
    async finish(linkId, accepted) {
      const { error } = await db.rpc("finish_razorpay_test_cancellation", { target_link: linkId, accepted });
      if (error) throw new Error("Cancellation acknowledgement unavailable.");
    },
  };
}

export function stalledCancellationStore(): CancellationStore {
  const base = cancellationStore();
  const db = backendClient();
  return {
    async request(linkId, actor) {
      const { data, error } = await db.rpc("request_razorpay_test_stalled_cancellation", { target_link: linkId, actor });
      if (error) throw new Error("Stalled cancellation request unavailable.");
      return data;
    },
    finish: base.finish,
  };
}

export async function testSubscriptionManagement(linkId: string) {
  const { data, error } = await backendClient().from("razorpay_test_subscription_management")
    .select("cancellation_state,last_checked_at,last_result").eq("link_id", linkId).maybeSingle();
  if (error) throw new Error("Subscription management unavailable.");
  return data;
}

export async function dueTestSubscriptions() {
  const { data, error } = await backendClient().rpc("due_razorpay_test_reconciliations");
  if (error) throw new Error("Recovery queue unavailable.");
  return data;
}
