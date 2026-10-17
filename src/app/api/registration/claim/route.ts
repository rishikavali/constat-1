import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  registrationRequestAllowed,
  registrationResponse,
  registrationSession,
} from "@/lib/registration-http";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  if (!registrationRequestAllowed(request))
    return registrationResponse(
      { error: "Invalid registration request." },
      403,
    );
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user)
      return registrationResponse(
        { error: "Confirm your email, then log in to finish registration." },
        401,
      );
    const session = await registrationSession(request);
    const { store, config } = session;
    // Confirmation links may open in another browser. The server-owned Auth
    // metadata and confirmed identity can recover their own checkout safely.
    const registrationId = user.app_metadata.constat_registration;
    const checkout =
      (session.checkout?.actor_id === user.id ? session.checkout : null) ??
      (typeof registrationId === "string" ? await store.get(registrationId) : null) ??
      (await store.getByActor(user.id));
    if (
      !checkout ||
      user.id !== checkout.actor_id ||
      user.email?.toLowerCase() !== checkout.email ||
      !user.email_confirmed_at ||
      (!checkout.existing_account && user.app_metadata.constat_registration !== checkout.id) ||
      checkout.provider_mode !== config.mode ||
      checkout.plan_id !== config.planId
    ) {
      return registrationResponse(
        { error: "The account must match the confirmed checkout email." },
        403,
      );
    }
    if (checkout.claimed_at) return registrationResponse({ claimed: true });
    const result = await store.inspect(checkout, config);
    if (result.state !== "paid")
      return registrationResponse(
        {
          state: result.state,
          error:
            "A current, unrefunded paid period is required. Access remains locked.",
        },
        409,
      );
    const { data, error } = await store.db.rpc("claim_registration_checkout", {
      target_checkout: checkout.id,
      actor: user.id,
      facts: result.facts,
      checked: result.checked,
    });
    if (error || !data)
      return registrationResponse(
        {
          error:
            "Your subscription could not be attached. Do not pay again; retry verification or contact support.",
        },
        409,
      );
    return registrationResponse({ claimed: true });
  } catch {
    return registrationResponse(
      {
        error:
          "Subscription verification is unavailable. Access remains locked.",
      },
      503,
    );
  }
}
