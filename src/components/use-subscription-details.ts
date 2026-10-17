"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { billingUiMode } from "@/lib/billing-mode";
import { onSiteAccessChanged } from "@/lib/site-access-refresh";
import type { SubscriptionDetails } from "@/lib/site-billing-display";

/** Read-only provider check; never recovers, cancels, resumes or charges. */
export function useSubscriptionDetails(organizationId: string, projectId: string, enabled: boolean) {
  const [result, setResult] = useState<{ key: string; details: SubscriptionDetails | null; error: boolean }>({ key: "", details: null, error: false });
  const key = `${organizationId}:${projectId}`;
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    const request = ++sequence.current;
    try {
      const response = await fetch(`/api/razorpay/${billingUiMode}-site-management`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, projectId, action: "status" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error();
      if (request === sequence.current) setResult({ key, details: data, error: false });
    } catch {
      if (request === sequence.current) setResult({ key, details: null, error: true });
    }
  }, [enabled, key, organizationId, projectId]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void Promise.resolve().then(() => { if (active) void refresh(); });
    const unsubscribe = onSiteAccessChanged(id => { if (id === projectId) void refresh(); });
    const onFocus = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(onFocus, 60_000);
    const current = sequence;
    return () => { active = false; current.current++; unsubscribe(); window.removeEventListener("focus", onFocus); window.clearInterval(timer); };
  }, [enabled, projectId, refresh]);
  return { details: enabled && result.key === key ? result.details : null,
    error: enabled && result.key === key && result.error, refresh };
}
