import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { TestSubscriptionLink, TestWebhookEvent, RazorpayTestFunctions } from "@/lib/supabase/razorpay-test.types";

export type Reservation = { created: boolean; link: TestSubscriptionLink };
export type ReceiveEvent = RazorpayTestFunctions["receive_razorpay_test_event"]["Args"];
export type FinishEvent = RazorpayTestFunctions["finish_razorpay_test_event"]["Args"];
export interface TestBillingStore {
  reserve(organizationId: string, userId: string, planId: string): Promise<Reservation>;
  bind(linkId: string, subscriptionId: string): Promise<void>;
  find(subscriptionId: string): Promise<TestSubscriptionLink | null>;
  receive(event: ReceiveEvent): Promise<TestWebhookEvent>;
  finish(event: FinishEvent): Promise<string>;
}

/** Never use cookies or export this client to the browser. No settlement method. */
export function testBillingStore(): TestBillingStore {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Test billing backend is not configured.");
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return {
    async reserve(organizationId, userId, planId) {
      const { data, error } = await db.rpc("reserve_razorpay_test_subscription", {
        target_organization: organizationId, actor: userId, target_plan: planId,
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
