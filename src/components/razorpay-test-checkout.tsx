"use client";

import { useRef, useState } from "react";
import { SITE_MONTHLY_PAISE } from "@/lib/company-billing";
import { Button, useExternalDialogHandoff } from "./ui";
import { toast } from "sonner";
import { notifySiteAccessChanged } from "@/lib/site-access-refresh";
import { billingUiMode, billingCheckoutVisible } from "@/lib/billing-mode";

type CheckoutResponse = {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
};

type CheckoutOptions = {
  subscription_card_change?: boolean;
  key: string;
  subscription_id: string;
  name: string;
  description: string;
  handler: (response: CheckoutResponse) => void;
  modal: { ondismiss: () => void };
  prefill?: { email: string };
  readonly?: { email: boolean };
  retry?: { enabled: boolean };
};

declare global {
  interface Window {
    Razorpay?: new (options: CheckoutOptions) => {
      open: () => void; close?: () => void;
      on?: (event: "payment.failed", handler: () => void) => void;
    };
  }
}

export function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => window.Razorpay ? resolve() : reject(new Error("Checkout failed to load."));
    script.onerror = () => { script.remove(); reject(new Error("Checkout failed to load.")); };
    document.head.append(script);
  });
}

type CheckoutProps = {
  organizationId: string;
  projectId: string;
  siteName: string;
  siteCount: number;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  replaceLinkId?: string;
};

// The owner lives outside Dialog.Content. Releasing Radix's modal locks for
// Razorpay may unmount the button, but must not discard verification state.
export function useSiteCheckout({ organizationId, projectId, siteName, siteCount, disabled, onBusyChange, replaceLinkId }: CheckoutProps) {
  const mode = billingUiMode;
  const label = mode === "test" ? "Test Mode" : "Live Mode";
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const verifying = useRef(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const restoreDialog = useRef<(() => void) | null>(null);
  function report(message: string, failed = false) {
    if (restoreDialog.current) { if (failed) toast.error(message); else toast.info(message); }
    if (failed) setError(message); else setResult(message);
  }

  function finish() {
    inFlight.current = false;
    verifying.current = false;
    setBusy(false);
    onBusyChange(false);
    restoreDialog.current?.(); restoreDialog.current = null;
    notifySiteAccessChanged(projectId);
  }

  async function verify(response: CheckoutResponse) {
    if (verifying.current) return;
    verifying.current = true;
    try {
      const confirmation = await fetch(`/api/razorpay/${mode}-subscription/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(response),
      });
      const data = await confirmation.json();
      if (confirmation.status === 202) {
        report("Checkout returned; authorization is still processing. Access has not been granted.");
        return;
      }
      if (!confirmation.ok) {
        throw new Error(data.error ?? "Test checkout could not be verified.");
      }
      if (!data.verified) throw new Error("Checkout could not be verified.");
      report(data.initialChargeCaptured
        ? "Payment captured. Waiting for independently verified server settlement; this page will update when the site is unlocked."
        : "Razorpay confirmed authorization. The first monthly charge has not been confirmed. Paid sites are not activated.");
    } catch (caught) {
      report(caught instanceof Error ? caught.message : "Checkout could not be verified.", true);
    } finally {
      finish();
    }
  }

  async function openCheckout(handoff: ReturnType<typeof useExternalDialogHandoff>) {
    if (inFlight.current || disabled || result || !billingCheckoutVisible) return;
    inFlight.current = true;
    setBusy(true);
    onBusyChange(true);
    setError("");
    setResult("");
    try {
      const response = await fetch(`/api/razorpay/${mode}-subscription`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, projectId, ...(replaceLinkId ? { replaceLinkId } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Checkout could not start.");
      if (!new RegExp(`^rzp_${mode}_[A-Za-z0-9]+$`).test(data.keyId ?? "") || data.siteCount !== siteCount ||
          data.amountPaise !== siteCount * SITE_MONTHLY_PAISE) {
        throw new Error("Site choices changed. Reload and try again.");
      }
      await loadCheckout();
      if (!window.Razorpay) throw new Error("Checkout failed to load.");
      const checkout = new window.Razorpay({
        key: data.keyId,
        subscription_id: data.subscriptionId,
        name: "Constat",
        description: `${siteCount} site${siteCount === 1 ? ` · ${siteName}` : "s"} · ₹2,999/site/month · ${label}`,
        handler: (checkoutResponse) => { void verify(checkoutResponse); },
        modal: { ondismiss: () => { if (!verifying.current) finish(); } },
      });
      checkout.on?.("payment.failed", () => report("Payment failed. No paid access was granted. You can retry the same subscription in checkout.", true));
      restoreDialog.current = handoff?.() ?? null;
      checkout.open();
    } catch (caught) {
      report(caught instanceof Error ? caught.message : "Test checkout could not start.", true);
      finish();
    }
  }

  function reset() {
    if (inFlight.current) return;
    setResult(""); setError("");
  }
  return { busy, result, error, openCheckout, reset, label, mode };
}

type CheckoutController = ReturnType<typeof useSiteCheckout>;
export function RazorpayTestCheckout({ controller, siteCount, disabled, continuePayment = false }: {
  controller: CheckoutController; siteCount: number; disabled: boolean; continuePayment?: boolean;
}) {
  const handoff = useExternalDialogHandoff();
  const { busy, result, error, openCheckout, label, mode } = controller;
  return (
    <div>
      <p className="muted">
        Razorpay {label}. This authorizes a monthly subscription for {siteCount} selected
        {siteCount === 1 ? " site" : " sites"} at ₹2,999 per site, including GST. {mode === "test" && "Test payments use no real money. "}This site’s renewal date starts with its own paid cycle. Checkout confirmation alone does not grant access. If checkout is cancelled or fails, the site stays pending and you can retry here without creating a second subscription.
      </p>
      <Button type="button" disabled={busy || disabled || Boolean(result) || !billingCheckoutVisible} onClick={() => void openCheckout(handoff)}>
        {busy ? `Opening ${label} checkout…` : continuePayment ? "Continue payment" : mode === "test" ? "Test Razorpay checkout" : "Pay ₹2,999/month for this site"}
      </Button>
      {result && <p role="status">{result}</p>}
      {error && <p role="alert" className="error-message">{error}</p>}
    </div>
  );
}
