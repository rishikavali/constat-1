import type { RegistrationCheckout } from "@/lib/supabase/registration.types";
import * as billing from "./razorpay";

export const checkout: RegistrationCheckout = {
  id: "00000000-0000-4000-8000-000000000010",
  email: "registration@example.test",
  provider_mode: "test",
  plan_id: billing.link.plan_id,
  actor_id: billing.link.created_by,
  recovery_user_id: null,
  existing_account: false,
  organization_id: billing.link.organization_id,
  project_id: billing.link.project_ids[0],
  link_id: billing.link.id,
  company_name: "Registration fixture",
  site_name: "New site",
  location: "Test location",
  start_date: "2026-01-01",
  subscription_id: billing.subscription.id,
  created_at: billing.link.created_at,
  linked_at: billing.link.linked_at,
  attempt_state: "created",
  verified_facts: null,
  verified_at: null,
  account_started_at: null,
  claimed_at: null,
  review_at: null,
  closed_at: null,
};
export const details = {
  email: checkout.email,
  companyName: checkout.company_name,
  siteName: checkout.site_name,
  location: checkout.location,
  startDate: checkout.start_date,
};
export const confirmedUser = {
  id: checkout.actor_id,
  email: checkout.email,
  email_confirmed_at: "2026-01-02T00:00:00Z",
  app_metadata: { constat_registration: checkout.id },
};
