import "server-only";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";
import type { RegistrationCheckout } from "./supabase/registration.types";
import type { RegistrationDetails } from "./registration";
import { inspectRegistrationPayment } from "./registration";
import * as test from "./razorpay/client";
import * as live from "./razorpay/live-client";

export function registrationConfiguration() {
  const testEnabled =
    process.env.RAZORPAY_TEST_CHECKOUT_ENABLED === "true" &&
    process.env.RAZORPAY_TEST_SITE_BILLING_ENABLED === "true" &&
    process.env.RAZORPAY_TEST_ENTITLEMENTS_ENABLED === "true";
  const liveEnabled =
    process.env.RAZORPAY_LIVE_CHECKOUT_ENABLED === "true" &&
    process.env.RAZORPAY_LIVE_SITE_BILLING_ENABLED === "true" &&
    process.env.RAZORPAY_LIVE_ENTITLEMENTS_ENABLED === "true";
  if (testEnabled === liveEnabled ||
      (testEnabled && process.env.CONSTAT_DEPLOYMENT_ENV === "production"))
    throw new Error("Subscription checkout is unavailable.");
  const mode = liveEnabled ? "live" : "test";
  const keyId =
    mode === "test" ? test.razorpayTestKeyId() : live.razorpayLiveKeyId();
  const planId =
    process.env[`RAZORPAY_${mode.toUpperCase()}_SITE_PLAN_ID`] ?? "";
  const secret = process.env[`RAZORPAY_${mode.toUpperCase()}_KEY_SECRET`] ?? "";
  if (!/^plan_[A-Za-z0-9]+$/.test(planId) || !secret)
    throw new Error("Subscription checkout is unavailable.");
  return {
    mode,
    keyId,
    planId,
    secret,
    create:
      mode === "test"
        ? test.createTestSubscription
        : live.createLiveSubscription,
    provider:
      mode === "test"
        ? {
            subscription: test.fetchTestSubscription,
            plan: test.fetchTestPlan,
            payment: test.fetchTestPayment,
            invoice: test.fetchTestInvoice,
            invoices: test.fetchTestInvoices,
          }
        : {
            subscription: live.fetchLiveSubscription,
            plan: live.fetchLivePlan,
            payment: live.fetchLivePayment,
            invoice: live.fetchLiveInvoice,
            invoices: live.fetchLiveInvoices,
          },
  };
}

export function registrationBackend() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Registration backend unavailable.");
  return createClient<Database>(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function registrationStore() {
  const db = registrationBackend();
  return {
    db,
    async mode(mode: string) {
      const { data, error } = await db.rpc("billing_runtime_mode");
      if (error || data !== mode)
        throw new Error("The billing mode does not match this deployment.");
    },
    async step(checkout: RegistrationCheckout) {
      const { data, error } = await db.rpc("registration_account_step", {
        target_checkout: checkout.id,
      });
      if (error || !data) throw new Error("Account status unavailable.");
      return data;
    },
    async get(id: string) {
      if (!z.uuid().safeParse(id).success) return null;
      const { data, error } = await db
        .from("registration_checkouts")
        .select("*")
        .is("closed_at", null)
        .or(`id.eq.${id},recovery_user_id.eq.${id}`)
        .maybeSingle();
      if (error) throw new Error("Checkout state unavailable.");
      return data;
    },
    async getByActor(actorId: string) {
      if (!z.uuid().safeParse(actorId).success) return null;
      const { data, error } = await db
        .from("registration_checkouts")
        .select("*")
        .is("closed_at", null)
        .or(`actor_id.eq.${actorId},recovery_user_id.eq.${actorId}`)
        .maybeSingle();
      if (error) throw new Error("Checkout state unavailable.");
      return data;
    },
    async find(subscriptionId: string, mode: "test" | "live") {
      const { data, error } = await db
        .from("registration_checkouts")
        .select("*")
        .is("closed_at", null)
        .eq("subscription_id", subscriptionId)
        .eq("provider_mode", mode)
        .maybeSingle();
      if (error) throw new Error("Checkout state unavailable.");
      return data;
    },
    async reserve(
      id: string,
      details: RegistrationDetails,
      mode: string,
      planId: string,
      existingActor: string | null,
    ) {
      const { data, error } = await db.rpc("reserve_registration_checkout", {
        request_id: id,
        customer_email: details.email,
        company: details.companyName,
        site: details.siteName,
        site_location: details.location,
        starts: null,
        payment_mode: mode,
        target_plan: planId,
        existing_actor: existingActor,
      });
      if (error?.code === "23505") return { conflict: true } as const;
      if (error || !data) {
        // Exclude the database message, which can contain customer details.
        console.warn("Registration reservation failed", {
          code: /^(?:[A-Z0-9]{5}|PGRST\d{3})$/.test(error?.code ?? "") ? error?.code : null,
        });
        throw new Error(
          "An account or checkout may already exist for this email. Use Login or resume the original checkout; no second subscription was created.",
        );
      }
      return data as unknown as {
        created: boolean;
        checkout: RegistrationCheckout;
      };
    },
    async bind(id: string, subscriptionId: string) {
      const { error } = await db.rpc("bind_registration_checkout", {
        target_checkout: id,
        provider_subscription: subscriptionId,
      });
      if (error) throw new Error("Checkout binding requires review.");
    },
    async observe(id: string, state: "abandoned" | "failed" | "review") {
      const { error } = await db.rpc("observe_registration_checkout", {
        target_checkout: id,
        state,
      });
      if (error) throw new Error("Checkout observation unavailable.");
    },
    async inspect(
      checkout: RegistrationCheckout,
      config = registrationConfiguration(),
    ) {
      if (
        checkout.provider_mode !== config.mode ||
        checkout.plan_id !== config.planId
      )
        throw new Error("Checkout mode mismatch.");
      await this.mode(config.mode);
      const result = await inspectRegistrationPayment(
        checkout,
        config.provider,
      );
      if (result.state === "paid") {
        const { error } = await db.rpc("verify_registration_payment", {
          target_checkout: checkout.id,
          facts: result.facts,
          checked: result.checked,
        });
        if (error) throw new Error("Paid-period verification requires review.");
      } else if (result.state === "review")
        await this.observe(checkout.id, "review");
      return result;
    },
  };
}

/** Called only after the shared webhook verifier has authenticated raw bytes.
 * Unclaimed payments are evidence, never operational entitlements. */
export async function reconcileRegistrationWebhook(
  subscriptionId: string,
  mode: "test" | "live",
) {
  const config = registrationConfiguration();
  if (config.mode !== mode) return null;
  const store = registrationStore();
  const checkout = await store.find(subscriptionId, mode);
  if (!checkout) return null;
  const result = await store.inspect(checkout, config);
  return result.state === "review" || result.state === "expired"
    ? "rejected"
    : result.state === "paid" || result.state === "claimed"
      ? "observed"
      : "awaiting_registration_payment";
}
