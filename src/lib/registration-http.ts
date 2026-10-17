import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_MODE_COOKIE } from "./auth-mode";
import { browserFacingOrigin } from "./same-origin-redirect";
import { createClient } from "./supabase/server";
import { readRegistration, REGISTRATION_COOKIE } from "./registration";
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
export async function registrationSession(request: NextRequest) {
  const config = registrationConfiguration();
  const id = readRegistration(
    request.cookies.get(REGISTRATION_COOKIE)?.value,
    config.secret,
  );
  const store = registrationStore();
  await store.mode(config.mode);
  let checkout = id ? await store.get(id) : null;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user && checkout?.actor_id !== user.id)
    checkout = await store.getByActor(user.id);
  if (
    checkout &&
    (checkout.provider_mode !== config.mode ||
      checkout.plan_id !== config.planId)
  ) {
    throw new Error("Checkout configuration mismatch.");
  }
  return { checkout, store, config };
}
