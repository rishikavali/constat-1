import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  registrationBody,
  registrationRequestAllowed,
  registrationResponse,
  registrationSession,
} from "@/lib/registration-http";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  if (!registrationRequestAllowed(request))
    return registrationResponse({ error: "Invalid request." }, 403);
  try {
    const parsed = z
      .object({ state: z.enum(["abandoned", "failed"]) })
      .safeParse(await registrationBody(request));
    const { checkout, store } = await registrationSession(request);
    if (!parsed.success || !checkout)
      return registrationResponse({ error: "Checkout session required." }, 400);
    await store.observe(checkout.id, parsed.data.state);
    return registrationResponse({ state: parsed.data.state });
  } catch {
    return registrationResponse(
      { error: "Checkout state could not be saved." },
      503,
    );
  }
}
