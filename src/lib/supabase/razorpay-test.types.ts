// Handwritten from 20260928000100_razorpay_test_backend.sql; regenerate after apply.
import type { Json } from "./database.types";

export type TestSubscriptionLink = {
  id: string; organization_id: string; created_by: string; project_ids: string[];
  plan_id: string; quantity: number; unit_amount_paise: number; expected_amount_paise: number;
  currency: string; subscription_id: string | null; created_at: string; linked_at: string | null;
};
export type TestWebhookEvent = {
  event_id: string; body_sha256: string; event_kind: string; subscription_id: string | null;
  occurred_at: string; received_at: string; processed_at: string | null; result: string; link_id: string | null;
};
type Site = { link_id: string; organization_id: string; project_id: string };
type Charge = {
  payment_id: string; invoice_id: string; link_id: string; first_event_id: string;
  amount_paise: number; currency: string; period_start: string; period_end: string; verified_at: string;
};
type Relation<N extends string, C extends string[], R extends string, RC extends string[], One extends boolean = false> = {
  foreignKeyName: N; columns: C; isOneToOne: One; referencedRelation: R; referencedColumns: RC;
};
type Table<R, Optional extends keyof R, Relationships> = {
  Row: R; Insert: Omit<R, Optional> & Partial<Pick<R, Optional>>; Update: Partial<R>; Relationships: Relationships;
};
export type RazorpayTestTables = {
  razorpay_test_subscriptions: Table<TestSubscriptionLink,
    "id" | "unit_amount_paise" | "currency" | "subscription_id" | "created_at" | "linked_at", [
    Relation<"razorpay_test_subscriptions_organization_id_fkey", ["organization_id"], "organizations", ["id"], true>,
    Relation<"razorpay_test_subscriptions_created_by_fkey", ["created_by"], "profiles", ["id"]>
  ]>;
  razorpay_test_subscription_sites: Table<Site, never, [
    Relation<"razorpay_test_sites_link_fk", ["link_id", "organization_id"], "razorpay_test_subscriptions", ["id", "organization_id"]>,
    Relation<"razorpay_test_sites_project_fk", ["organization_id", "project_id"], "projects", ["organization_id", "id"]>
  ]>;
  razorpay_test_webhook_events: Table<TestWebhookEvent,
    "received_at" | "processed_at" | "result" | "link_id" | "subscription_id", [
    Relation<"razorpay_test_webhook_events_link_id_fkey", ["link_id"], "razorpay_test_subscriptions", ["id"]>
  ]>;
  razorpay_test_charges: Table<Charge, "currency" | "verified_at", [
    Relation<"razorpay_test_charges_link_id_fkey", ["link_id"], "razorpay_test_subscriptions", ["id"]>,
    Relation<"razorpay_test_charges_first_event_id_fkey", ["first_event_id"], "razorpay_test_webhook_events", ["event_id"]>
  ]>;
};
export type RazorpayTestFunctions = {
  reserve_razorpay_test_subscription: { Args: { target_organization: string; actor: string; target_plan: string }; Returns: Json };
  bind_razorpay_test_subscription: { Args: { target_link: string; provider_subscription: string }; Returns: undefined };
  receive_razorpay_test_event: { Args: { provider_event: string; body_hash: string; kind: string; provider_subscription: string | null; occurred: string }; Returns: Json };
  finish_razorpay_test_event: { Args: { provider_event: string; body_hash: string; outcome: string; target_link: string | null;
    provider_payment?: string; provider_invoice?: string; paid_amount?: number; period_from?: string; period_to?: string }; Returns: string };
};
