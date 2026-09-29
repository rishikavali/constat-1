"use client";

import { useRef, useState } from "react";
import { SITE_MONTHLY_PAISE } from "@/lib/company-billing";
import { Button } from "./ui";

type CheckoutResponse = {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
};

type CheckoutOptions = {
  key: string;
  subscription_id: string;
  name: string;
  description: string;
  handler: (response: CheckoutResponse) => void;
  modal: { ondismiss: () => void };
};

declare global {
  interface Window {
    Razorpay?: new (options: CheckoutOptions) => { open: () => void };
  }
}

function loadCheckout(): Promise<void> {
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

export function RazorpayTestCheckout({ organizationId, projectId, siteCount, disabled, onBusyChange }: {
  organizationId: string;
  projectId: string;
  siteCount: number;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const verifying = useRef(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  function finish() {
    inFlight.current = false;
    verifying.current = false;
    setBusy(false);
    onBusyChange(false);
  }

  async function verify(response: CheckoutResponse) {
    if (verifying.current) return;
    verifying.current = true;
    try {
      const confirmation = await fetch("/api/razorpay/test-subscription/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(response),
      });
      const data = await confirmation.json();
      if (confirmation.status === 202) {
        setResult("Test checkout returned; Razorpay is still processing the authorization. Check its Test Mode dashboard.");
        return;
      }
      if (!confirmation.ok) {
        throw new Error(data.error ?? "Test checkout could not be verified.");
      }
      if (!data.verified) throw new Error("Test checkout could not be verified.");
      setResult(data.initialChargeCaptured
        ? "Test payment captured. Waiting for independently verified server settlement; this page will update when the site is unlocked."
        : "Razorpay Test Mode confirmed authorization. The first monthly charge has not been confirmed. Paid sites are not activated.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Test checkout could not be verified.");
    } finally {
      finish();
    }
  }

  async function openCheckout() {
    if (inFlight.current || disabled || result) return;
    inFlight.current = true;
    setBusy(true);
    onBusyChange(true);
    setError("");
    setResult("");
    try {
      const response = await fetch("/api/razorpay/test-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, projectId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Test checkout could not start.");
      if (data.siteCount !== siteCount ||
          data.amountPaise !== siteCount * SITE_MONTHLY_PAISE) {
        throw new Error("Site choices changed. Reload and try again.");
      }
      await loadCheckout();
      if (!window.Razorpay) throw new Error("Checkout failed to load.");
      const checkout = new window.Razorpay({
        key: data.keyId,
        subscription_id: data.subscriptionId,
        name: "Constat",
        description: `${siteCount} site${siteCount === 1 ? "" : "s"} · ₹2,999/site/month · Test Mode`,
        handler: (checkoutResponse) => { void verify(checkoutResponse); },
        modal: { ondismiss: () => { if (!verifying.current) finish(); } },
      });
      checkout.open();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Test checkout could not start.");
      finish();
    }
  }

  return (
    <div>
      <p className="muted">
        Razorpay Test Mode only. This authorizes a monthly subscription for {siteCount} selected
        {siteCount === 1 ? " site" : " sites"} at ₹2,999 per site, including GST. Test payments use
        no real money. This site’s renewal date starts with its own paid cycle. Checkout confirmation alone does not grant access. If checkout is cancelled or fails, the site stays pending and you can retry here without creating a second subscription.
      </p>
      <Button type="button" disabled={busy || disabled || Boolean(result)} onClick={() => void openCheckout()}>
        {busy ? "Opening Test Mode checkout…" : "Test Razorpay checkout"}
      </Button>
      {result && <p role="status">{result}</p>}
      {error && <p role="alert" className="error-message">{error}</p>}
    </div>
  );
}
