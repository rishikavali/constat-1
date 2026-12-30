import { createHash, randomBytes } from "node:crypto";
import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { INBOX_SCOPE, registrationSchema, REGISTRATION_COOKIE, REGISTRATION_MAX_AGE, sealRegistration } from "@/lib/registration";
import { registrationBody, registrationRequestAllowed, registrationResponse, registrationSession } from "@/lib/registration-http";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";

export const runtime = "nodejs";

// Never derive a bearer link from Host or forwarded headers.
const origin = "https://constat-staging.yadavrishik22.workers.dev";
const payload = z.union([
  registrationSchema.pick({ email: true }).strict(),
  z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(),
]);
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

async function sendLink(email: string, token: string, key: string) {
  // A fragment stays out of HTTP request logs and referrers. Only a deliberate
  // same-origin POST redeems the link, never a mail scanner's GET.
  const link = origin + "/subscribe#resume=" + token;
  try {
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "ConStat <signup@auth.constat.in>",
        to: [email],
        subject: "Resume your ConStat staging signup",
        text: [
          "Continue your original ConStat signup. If you already paid, you won’t need to pay again.",
          link,
          "This link works once and expires in 15 minutes. Open it in a signed-out browser.",
          "If you didn't request it, ignore this email. Do not share the link.",
        ].join("\n\n"),
      }),
      // The staging workerd compatibility date rejects redirect: "error".
      // Do not follow redirects with the sending credential.
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    console.info("Registration recovery delivery", { status: result.status });
  } catch {
    console.warn("Registration recovery delivery unavailable");
  }
}

export async function POST(request: NextRequest) {
  if (!registrationRequestAllowed(request) || browserFacingOrigin(request) !== origin)
    return registrationResponse({ error: "Invalid request." }, 403);
  if (process.env.CONSTAT_DEPLOYMENT_ENV !== "staging" ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://ckyhjqyswmswewmkwcnb.supabase.co")
    return registrationResponse({ error: "Signup recovery is unavailable." }, 404);
  const parsed = payload.safeParse(await registrationBody(request));
  if (!parsed.success) return registrationResponse({ error: "Check your email or link." }, 400);
  try {
    const { store, config, user } = await registrationSession(request);
    if (config.mode !== "test") throw new Error("Unexpected mode");
    if ("email" in parsed.data) {
      const key = process.env.RESEND_API_KEY;
      if (!key) throw new Error("Delivery unavailable");
      const { email } = parsed.data;
      const token = randomBytes(32).toString("base64url");
      const { data, error } = await store.db.rpc("issue_registration_recovery", {
        customer_email: email, target_plan: config.planId, token_digest: digest(token),
      });
      if (error) throw new Error("Delivery unavailable");
      // Same public response for unknown, rate-limited and reserved addresses.
      if (data === true) after(() => sendLink(email, token, key));
      return registrationResponse({ requested: true }, 202);
    }
    if (user) return registrationResponse({
      error: "You’re signed in. Open the original email link in a private window to resume safely.",
    }, 409);
    const { data: id, error } = await store.db.rpc("consume_registration_recovery", {
      target_plan: config.planId, token_digest: digest(parsed.data.token),
    });
    if (error) throw new Error("Verification unavailable");
    if (!id) return registrationResponse({
      error: "This link has expired or can’t be used. Request another link or contact support.",
    }, 400);
    const response = registrationResponse({ resumed: true });
    response.cookies.set(REGISTRATION_COOKIE, sealRegistration(
      id, Date.now() + REGISTRATION_MAX_AGE * 1000, config.secret, INBOX_SCOPE,
    ), { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: REGISTRATION_MAX_AGE });
    return response;
  } catch {
    return registrationResponse({ error: "Signup recovery is unavailable. Try again later." }, 503);
  }
}
