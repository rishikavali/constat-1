import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { SITE_MONTHLY_PAISE } from "@/lib/company-billing";
import { RazorpayTestRequestError } from "@/lib/razorpay/client";
import {
  registrationSchema,
  readRegistration,
  sealRegistration,
  registrationLink,
  REGISTRATION_COOKIE,
  REGISTRATION_MAX_AGE,
} from "@/lib/registration";
import {
  registrationConfiguration,
  registrationStore,
} from "@/lib/registration-backend";
import {
  registrationBody,
  registrationRequestAllowed,
  registrationResponse,
  registrationSession,
} from "@/lib/registration-http";
import {
  subscriptionMatches,
  subscriptionNotes,
} from "@/lib/razorpay/charge-evidence";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!registrationRequestAllowed(request))
    return registrationResponse(
      { error: "Billing is unavailable in the demo." },
      403,
    );
  try {
    const { checkout, store, config } = await registrationSession(request);
    if (!checkout) {
      const supabase = await createClient();
      const { data: { user } } = await supabase.auth.getUser();
      return registrationResponse({
        state: "empty",
        mode: config.mode,
        accountEmail: user?.email?.trim().toLowerCase() ?? null,
      });
    }
    const result = await store.inspect(checkout, config);
    return registrationResponse({
      state: result.state,
      mode: config.mode,
      email: checkout.email,
      companyName: checkout.company_name,
      siteName: checkout.site_name,
      location: checkout.location,
      periodEnd: result.state === "paid" ? result.periodEnd : undefined,
      existingAccount: checkout.existing_account,
    });
  } catch {
    return registrationResponse(
      {
        error:
          "Checkout status is unavailable. No account or access has been granted.",
      },
      503,
    );
  }
}

export async function POST(request: NextRequest) {
  if (!registrationRequestAllowed(request))
    return registrationResponse({ error: "Invalid checkout request." }, 403);
  let config;
  try {
    config = registrationConfiguration();
  } catch {
    return registrationResponse(
      { error: "Subscription checkout is unavailable." },
      404,
    );
  }
  const parsed = registrationSchema.safeParse(await registrationBody(request));
  if (!parsed.success)
    return registrationResponse(
      { error: "Enter a valid email, company, site and location." },
      400,
    );
  let existingActor: string | null = null;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      existingActor = user.id;
      if (user.email?.trim().toLowerCase() !== parsed.data.email)
        return registrationResponse({ error: "Use your signed-in email for this checkout." }, 403);
    }
  } catch {
    return registrationResponse(
      { error: "Account status is unavailable. Checkout has not started." },
      503,
    );
  }
  const store = registrationStore();
  let id = readRegistration(
    request.cookies.get(REGISTRATION_COOKIE)?.value,
    config.secret,
  ) ?? randomUUID();
  if (existingActor) {
    try {
      // A browser may still hold another account's checkout cookie. Resume
      // only this confirmed account's reservation.
      id = (await store.getByActor(existingActor))?.id ?? randomUUID();
    } catch {
      return registrationResponse({ error: "Account checkout is unavailable." }, 503);
    }
  }
  const reply = (body: unknown, status = 200) => {
    const response = registrationResponse(body, status);
    response.cookies.set(
      REGISTRATION_COOKIE,
      sealRegistration(
        id,
        Date.now() + REGISTRATION_MAX_AGE * 1000,
        config.secret,
      ),
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: REGISTRATION_MAX_AGE,
      },
    );
    return response;
  };
  // Before the reservation there is no provider write to reconcile. Keep the
  // same browser checkout ID so a retry also resumes any earlier reservation.
  try {
    await store.mode(config.mode);
  } catch {
    return reply({ error: "Billing is temporarily unavailable. Try again later." }, 503);
  }
  let plan;
  try {
    plan = await config.provider.plan(config.planId);
  } catch (error) {
    // Only log an HTTP status, never provider bodies, IDs or credentials.
    console.warn("Registration plan lookup failed", {
      mode: config.mode,
      status: error instanceof RazorpayTestRequestError ? error.status : null,
    });
    return reply({
      error: "We couldn't verify the monthly price. Try again later. No new payment was started.",
    }, 503);
  }
  try {
    if (
      plan.id !== config.planId ||
      plan.period !== "monthly" ||
      plan.interval !== 1 ||
      plan.item.currency !== "INR" ||
      plan.item.amount !== SITE_MONTHLY_PAISE
    )
      return reply({ error: "The monthly plan requires review." }, 409);
    const { created, checkout } = await store.reserve(
      id,
      parsed.data,
      config.mode,
      config.planId,
      existingActor,
    );
    if (
      !created &&
      (!checkout.subscription_id ||
        checkout.review_at ||
        checkout.account_started_at)
    ) {
      return reply(
        {
          error:
            "This checkout is pending or requires review. Resume its verification; no second subscription will be created.",
        },
        409,
      );
    }
    const link = registrationLink(checkout);
    const subscription = created
      ? await config.create({
          plan_id: config.planId,
          quantity: 1,
          total_count: 120,
          notes: subscriptionNotes(link),
        })
      : await config.provider.subscription(checkout.subscription_id!);
    if (
      !/^sub_[A-Za-z0-9]+$/.test(subscription.id) ||
      !subscriptionMatches(
        { ...link, subscription_id: subscription.id },
        subscription,
        plan,
      )
    )
      throw new Error("Unexpected subscription binding.");
    if (created) await store.bind(id, subscription.id);
    if (subscription.status !== "created")
      return reply(
        {
          state: "pending",
          error:
            "This subscription already started. Check its payment status; no second checkout will be opened.",
        },
        409,
      );
    return reply({
      state: "created",
      mode: config.mode,
      keyId: config.keyId,
      subscriptionId: subscription.id,
      amountPaise: SITE_MONTHLY_PAISE,
      email: checkout.email,
      existingAccount: checkout.existing_account,
    });
  } catch {
    // Never repeat a provider POST after an unknown result, or expose errors
    // containing account/provider details. The permanent reservation survives.
    return reply(
      {
        error:
          "Checkout could not start. An existing or uncertain checkout must be reviewed; no duplicate subscription will be created.",
      },
      409,
    );
  }
}
