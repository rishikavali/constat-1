import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_MODE_COOKIE } from "./auth-mode";
import { browserFacingOrigin } from "./same-origin-redirect";
import { createClient } from "./supabase/server";
import { INBOX_SCOPE, readRegistration, REGISTRATION_COOKIE } from "./registration";
import {
  registrationConfiguration,
  registrationStore,
} from "./registration-backend";

export function registrationResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}
export function registrationRequestAllowed(request: NextRequest) {
  return (
    request.cookies.get(DEMO_MODE_COOKIE)?.value !== "1" &&
    (request.method === "GET" ||
      request.headers.get("origin") === browserFacingOrigin(request))
  );
}
export async function registrationBody(request: NextRequest) {
  // Bound streamed requests too, including password-bearing signup requests.
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    return null;
  }
}
export async function registrationSession(
  request: { cookies: Pick<NextRequest["cookies"], "get"> },
  config = registrationConfiguration(),
) {
  const cookie = request.cookies.get(REGISTRATION_COOKIE)?.value;
  const inboxId = readRegistration(cookie, config.secret, Date.now(), INBOX_SCOPE);
  const id = inboxId ?? readRegistration(cookie, config.secret);
  const store = registrationStore();
  await store.mode(config.mode);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  // A signed-in customer must never inherit someone else's browser checkout.
  let checkout = user
    ? await store.getByActor(user.id)
    : id ? await store.get(id) : null;
  const testerId =
    config.mode === "test" &&
    process.env.CONSTAT_DEPLOYMENT_ENV === "staging" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === "https://ckyhjqyswmswewmkwcnb.supabase.co" &&
    user?.email_confirmed_at && user.email
      ? user.id : undefined;
  // An existing account reservation always wins over a separate test signup.
  const testId = !checkout && testerId
    ? readRegistration(cookie, config.secret, Date.now(), testerId)
    : null;
  if (testId) {
    checkout = await store.get(testId);
    if (checkout?.existing_account) throw new Error("Invalid test checkout.");
  }
  // A redeemed link for a deleted account rotates its cookie identifier.
  // In particular, never let the old checkout cookie create a new identity.
  if (checkout?.recovery_user_id &&
      checkout.recovery_user_id !== (testId ?? user?.id ?? id)) {
    checkout = null;
  }
  if (
    checkout &&
    (checkout.provider_mode !== config.mode ||
      checkout.plan_id !== config.planId)
  ) {
    throw new Error("Checkout configuration mismatch.");
  }
  const confirmedOwner = Boolean(checkout && user?.email_confirmed_at &&
    user.id === (checkout.recovery_user_id ?? checkout.actor_id) &&
    user.email?.toLowerCase() === checkout.email);
  const ownsEmail = confirmedOwner || Boolean(!user && inboxId && checkout);
  return {
    checkout, store, config, user, supabase, testerId, ownsEmail,
    testSignup: Boolean(testId && checkout),
  };
}
