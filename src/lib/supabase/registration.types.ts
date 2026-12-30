import type { Json } from "./database.types";

export type RegistrationCheckout = {
  id: string;
  email: string;
  provider_mode: "test" | "live";
  plan_id: string;
  actor_id: string;
  recovery_user_id: string | null;
  existing_account: boolean;
  organization_id: string;
  project_id: string;
  link_id: string;
  company_name: string;
  site_name: string;
  location: string;
  start_date: string | null;
  subscription_id: string | null;
  created_at: string;
  linked_at: string | null;
  attempt_state: "created" | "abandoned" | "failed";
  verified_facts: Json | null;
  verified_at: string | null;
  account_started_at: string | null;
  claimed_at: string | null;
  review_at: string | null;
  closed_at: string | null;
};
export type RegistrationTables = {
  registration_checkouts: {
    Row: RegistrationCheckout;
    Insert: Partial<RegistrationCheckout> &
      Pick<
        RegistrationCheckout,
        | "id"
        | "email"
        | "provider_mode"
        | "plan_id"
        | "company_name"
        | "site_name"
        | "location"
        | "start_date"
      >;
    Update: Partial<RegistrationCheckout>;
    Relationships: [];
  };
};
export type RegistrationFunctions = {
  registration_account_step: {
    Args: { target_checkout: string };
    Returns: "setup" | "recover" | "confirm" | "login" | "review";
  };
  issue_registration_recovery: {
    Args: { customer_email: string; target_plan: string; token_digest: string };
    Returns: boolean;
  };
  consume_registration_recovery: {
    Args: { target_plan: string; token_digest: string };
    Returns: string | null;
  };
  reserve_registration_checkout: {
    Args: {
      request_id: string;
      customer_email: string;
      company: string;
      site: string;
      site_location: string;
      starts: string | null;
      payment_mode: string;
      target_plan: string;
      existing_actor: string | null;
    };
    Returns: Json;
  };
  bind_registration_checkout: {
    Args: { target_checkout: string; provider_subscription: string };
    Returns: undefined;
  };
  observe_registration_checkout: {
    Args: { target_checkout: string; state: string };
    Returns: undefined;
  };
  verify_registration_payment: {
    Args: { target_checkout: string; facts: Json; checked: string };
    Returns: undefined;
  };
  begin_registration_account: {
    Args: { target_checkout: string };
    Returns: boolean;
  };
  claim_registration_checkout: {
    Args: {
      target_checkout: string;
      actor: string;
      facts: Json;
      checked: string;
    };
    Returns: Json;
  };
};
