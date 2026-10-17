import type { Json } from "./database.types";

export type RegistrationCheckout = {
  id: string;
  email: string;
  provider_mode: "test" | "live";
  plan_id: string;
  actor_id: string;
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
