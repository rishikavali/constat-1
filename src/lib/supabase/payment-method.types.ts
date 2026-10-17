import type { Json } from "./database.types";
export type PaymentMethodUpdate = {
  id: string; organization_id: string; project_id: string; actor: string; mode: "test" | "live";
  subscription_id: string; baseline: Json; state: "open" | "pending" | "verified" | "closed" | "review";
  payment_id: string | null; token_id: string | null; method_binding: string | null; masked_method: string | null;
  created_at: string; verified_at: string | null;
};
export type PaymentMethodTables = { subscription_payment_method_updates: {
  Row: PaymentMethodUpdate;
  Insert: Pick<PaymentMethodUpdate, "organization_id" | "project_id" | "actor" | "mode" | "subscription_id" | "baseline"> & Partial<PaymentMethodUpdate>;
  Update: Partial<PaymentMethodUpdate>; Relationships: [];
} };
