"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, useExternalDialogHandoff } from "./ui";
import { loadCheckout } from "./razorpay-test-checkout";
import { billingUiMode } from "@/lib/billing-mode";
import type { PaymentMethodDetails } from "@/lib/razorpay/payment-method";

type Confirmation = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
type Pending = { attemptId: string; response: Confirmation };
// Kept outside Modal.Content so the Razorpay handoff cannot unmount verification.
export function usePaymentMethod(company: string, project: string, enabled: boolean, onBusy: (busy: boolean) => void) {
  const [details, setDetails] = useState<PaymentMethodDetails | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false), verifying = useRef(false);
  const restore = useRef<(() => void) | null>(null);
  const pending = useRef<Pending | null>(null);
  const key = `constat:payment-method:${billingUiMode}:${company}:${project}`;
  const request = useCallback(async (action: "status" | "start" | "verify" | "dismiss", extra: object = {}) => {
    const response = await fetch(`/api/razorpay/${billingUiMode}-payment-method`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId: company, projectId: project, action, ...extra }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Payment method could not be checked.");
    return data as PaymentMethodDetails;
  }, [company, project]);
  const refresh = useCallback(async () => {
    try {
      setError("");
      if (!pending.current) { try { pending.current = JSON.parse(sessionStorage.getItem(key) || "null"); } catch { /* storage may be disabled */ } }
      const data = await request(pending.current ? "verify" : "status", pending.current || {});
      setDetails(data);
      if (["verified", "closed"].includes(data.result || "")) {
        pending.current = null;
        try { sessionStorage.removeItem(key); } catch { /* not required for confirmation */ }
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Payment method could not be checked."); }
  }, [key, request]);
  useEffect(() => {
    let active = true;
    if (enabled) void Promise.resolve().then(() => { if (active) void refresh(); });
    return () => { active = false; };
  }, [enabled, refresh]);
  function finish() {
    inFlight.current = false; verifying.current = false; setBusy(false); onBusy(false);
    restore.current?.(); restore.current = null;
  }
  async function start(handoff: ReturnType<typeof useExternalDialogHandoff>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); onBusy(true); setError("");
    let attemptId: string | undefined;
    try {
      await loadCheckout();
      const data = await request("start");
      attemptId = data.attemptId;
      if (!window.Razorpay || !attemptId || !data.subscriptionId || !new RegExp(`^rzp_${billingUiMode}_[A-Za-z0-9]+$`).test(data.keyId || "")) throw new Error("Payment-method update could not start.");
      setDetails(data);
      const checkout = new window.Razorpay({ key: data.keyId!, subscription_id: data.subscriptionId,
        subscription_card_change: true, name: "ConStat", description: "Change payment method for future renewals",
        retry: { enabled: false },
        handler: response => {
          if (verifying.current) return;
          verifying.current = true;
          pending.current = { attemptId: data.attemptId!, response };
          try { sessionStorage.setItem(key, JSON.stringify(pending.current)); } catch { /* server confirmation still runs */ }
          void refresh().finally(finish);
        },
        modal: { ondismiss: () => {
          if (verifying.current) return;
          void request("dismiss", { attemptId }).then(setDetails)
            .catch(() => setError("The update was closed, but its outcome could not be checked. Refresh payment status before trying again."))
            .finally(finish);
        } },
      });
      checkout.on?.("payment.failed", () => setError("Authorization failed. Close Razorpay to return; no changed method or additional paid access has been confirmed."));
      restore.current = handoff?.() ?? null;
      checkout.open();
    } catch (e) {
      if (attemptId) { try { setDetails(await request("dismiss", { attemptId })); } catch { /* refresh reconciles this attempt */ } }
      setError(e instanceof Error ? e.message : "Payment-method update could not start."); finish();
    }
  }
  async function closePrevious() {
    if (!details?.attemptId || inFlight.current) return;
    setBusy(true);
    try { setDetails(await request("dismiss", { attemptId: details.attemptId })); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Update could not be checked."); }
    finally { setBusy(false); }
  }
  return { details, error, busy, start, refresh, closePrevious };
}

export function PaymentMethod({ controller, showRefresh = true }: { controller: ReturnType<typeof usePaymentMethod>; showRefresh?: boolean }) {
  const handoff = useExternalDialogHandoff();
  const { details, busy, error } = controller;
  const unresolved = ["open", "pending", "review"].includes(details?.result || "");
  return <div className="site-payment-method">
    <p><strong>Payment method</strong><br />{details?.currentMethod || "Verified masked details are not available."}</p>
    {details?.restriction ? <p className="muted">{details.restriction}</p> : details && <>
      <p>Your billing date stays the same. Your updated payment method will be used for future renewals.</p>
      <p className="muted">Razorpay securely collects and authorizes the new method. It may request a small verification authorization, shown before you approve. This is not a monthly payment and does not add paid access.</p>
      <p className="muted">{details.supported}</p>
    </>}
    {details?.message && <p role="status">{details.message}</p>}
    {error && <p role="alert">{error}</p>}
    {!details && !error && <p role="status">Checking payment method…</p>}
    <div className="site-row-actions">
      <Button type="button" variant="secondary" disabled={busy || !details || !!details.restriction || unresolved} onClick={() => void controller.start(handoff)}>Change payment method</Button>
      {showRefresh && (error || unresolved || details?.restriction) && <Button type="button" variant="secondary" disabled={busy} onClick={() => void controller.refresh()}>Refresh payment status</Button>}
      {details?.result === "open" && <Button type="button" variant="ghost" disabled={busy} onClick={() => void controller.closePrevious()}>Close earlier update</Button>}
    </div>
  </div>;
}
