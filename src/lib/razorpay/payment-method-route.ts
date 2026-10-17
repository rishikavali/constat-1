import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { browserFacingOrigin } from "../same-origin-redirect";
import { renewalState } from "../site-renewal";
import { authenticatedCompanyAdmin } from "./test-auth";
import { testEntitlementScope } from "./settlement";
import { liveEntitlementScope } from "./live-settlement";
import { managePaymentMethod, MethodError } from "./payment-method-server";
const schema = z.object({ organizationId: z.uuid(), projectId: z.uuid(), action: z.enum(["status", "start", "verify", "dismiss"]),
  attemptId: z.uuid().optional(), response: z.object({ razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
    razorpay_subscription_id: z.string().regex(/^sub_[A-Za-z0-9]+$/), razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i) }).strict().optional(),
}).strict().refine(v => v.action === "verify" ? !!v.attemptId && !!v.response : !v.response)
  .refine(v => v.action !== "dismiss" || !!v.attemptId);
export function paymentMethodRoute(mode: "test" | "live") {
  return async (request: NextRequest) => {
    try {
      const scope = mode === "test" ? testEntitlementScope() : liveEntitlementScope();
      if (!scope || process.env[`RAZORPAY_${mode.toUpperCase()}_SITE_BILLING_ENABLED`] !== "true") return NextResponse.json({ error: "Unavailable." }, { status: 404 });
      if (request.headers.get("origin") !== browserFacingOrigin(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
      const parsed = schema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return NextResponse.json({ error: "Invalid payment-method request." }, { status: 400 });
      const auth = await authenticatedCompanyAdmin(parsed.data.organizationId);
      if (!auth) return NextResponse.json({ error: "Company Super Admin access required." }, { status: 403 });
      const access = await auth.supabase.rpc("project_renewal_status", { target_project_id: parsed.data.projectId });
      if (access.error) return NextResponse.json({ error: "Site access could not be verified." }, { status: 403 });
      const result = await managePaymentMethod(parsed.data, auth.user.id, mode, renewalState(access.data, parsed.data.projectId));
      return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return NextResponse.json({ error: error instanceof MethodError ? error.message : "Payment method could not be checked. Refresh payment status before trying another authorization." },
        { status: error instanceof MethodError ? error.status : 503, headers: { "Cache-Control": "no-store" } });
    }
  };
}
