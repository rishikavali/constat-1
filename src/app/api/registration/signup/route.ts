import type { NextRequest } from "next/server";
import { signupSchema } from "@/lib/auth-models";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import {
  registrationBody,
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
    const body = await registrationBody(request);
    const resend = typeof body === "object" && body !== null && "resend" in body && body.resend === true;
    const parsed = signupSchema.safeParse(body);
    if (!resend && !parsed.success)
      return registrationResponse(
        { error: "Check your name, email, username and password." },
        400,
      );
    const { checkout, store, config, user, supabase, testSignup, ownsEmail } = await registrationSession(request);
    if (!checkout || !ownsEmail || checkout.existing_account || (!resend && parsed.data?.email !== checkout.email))
      return registrationResponse(
        { error: "Use the original checkout email." },
        403,
      );
    if (user && !testSignup)
      return registrationResponse(
        {
          error:
            "Use your signed-in account; a second account will not be created.",
        },
        409,
      );
    const payment = await store.inspect(checkout, config);
    if (payment.state !== "paid")
      return registrationResponse(
        {
          state: payment.state,
          error:
            "A verified first paid monthly period is required before signup.",
        },
        409,
      );
    // Fail closed if a future deployment disables email confirmation. Payment
    // proves the subscription, not ownership of the checkout email address.
    const settings = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`,
      {
        headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!settings.ok || (await settings.json()).mailer_autoconfirm !== false) {
      return registrationResponse(
        {
          error:
            "Email verification is unavailable. Your paid checkout remains reserved.",
        },
        503,
      );
    }
    const accountId = checkout.recovery_user_id ?? checkout.actor_id;
    // A resend can only read the reserved identity. It never creates a user,
    // begins account setup, or changes credentials.
    const { data: begin, error: beginError } = resend
      ? { data: false, error: null }
      : await store.db.rpc("begin_registration_account", { target_checkout: checkout.id });
    if (beginError)
      return registrationResponse(
        {
          error:
            "Account creation needs review. Your payment remains reserved.",
        },
        409,
      );
    let account;
    if (begin && parsed.success) {
      const result = await store.db.auth.admin.createUser({
        id: accountId,
        email: checkout.email,
        password: parsed.data.password,
        email_confirm: false,
        user_metadata: {
          full_name: parsed.data.fullName,
          username: parsed.data.username,
        },
        app_metadata: { constat_registration: checkout.id },
      });
      account = result.data.user;
      if (result.error || !account) {
        const recovered = await store.db.auth.admin.getUserById(accountId);
        account = recovered.data.user;
        if (!account)
          return registrationResponse(
            {
              error:
                "Account creation is incomplete or uncertain. Do not pay again; resume this checkout or contact support.",
            },
            503,
          );
      }
    } else {
      const result = await store.db.auth.admin.getUserById(accountId);
      account = result.data.user;
    }
    if (
      !account ||
      account.id !== accountId ||
      account.email?.toLowerCase() !== checkout.email ||
      account.app_metadata.constat_registration !== checkout.id
    ) {
      return registrationResponse(
        {
          error:
            "Account creation needs review. No second account or payment will be created.",
        },
        409,
      );
    }
    if (account.email_confirmed_at)
      return registrationResponse({
        confirmationRequired: false,
        loginRequired: true,
      });
    const sent = await supabase.auth.resend({
      type: "signup",
      email: checkout.email,
      options: {
        emailRedirectTo: `${browserFacingOrigin(request)}/auth/callback?next=/subscribe/complete`,
      },
    });
    if (sent.error)
      return registrationResponse(
        {
          confirmationRequired: true,
          emailSent: false,
          notice:
            "Your account is awaiting email confirmation. The email could not be sent yet; retry confirmation without paying again.",
        },
        202,
      );
    return registrationResponse({
      confirmationRequired: true,
      emailSent: true,
    });
  } catch {
    return registrationResponse(
      {
        error:
          "Registration is unavailable. Your payment remains reserved; access has not been granted.",
      },
      503,
    );
  }
}
