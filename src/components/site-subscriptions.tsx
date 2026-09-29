"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "./store";
import { Button } from "./ui";
import { RazorpayTestCheckout } from "./razorpay-test-checkout";

type State = { status: string; effective_slots: number; period_end: string | null; subscription_status: string | null; requires_payment: boolean };

function SiteSubscription({ organizationId, project }: { organizationId: string; project: { id: string; name: string } }) {
  const { supabase } = useStore();
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [message, setMessage] = useState("");
  const reconciling = useRef(false);
  const request = useRef(0);
  useEffect(() => {
    let active = true;
    const counter = request;
    async function load() {
      const id = ++counter.current;
      try {
        const result = await supabase.rpc("project_test_entitlement_status", { target_project_id: project.id });
        if (!active || id !== counter.current) return;
        if (result.error || !result.data || typeof result.data !== "object" || Array.isArray(result.data)) throw new Error();
        setState(result.data as State); setError("");
      } catch {
        if (active && id === counter.current) setError("Site subscription could not be checked.");
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => { active = false; counter.current++; window.clearInterval(timer); };
  }, [project.id, supabase, retry]);
  return <section className="content-section" aria-label={`Subscription for ${project.name}`}>
    <h3>{project.name}</h3>
    {error ? <p role="alert">{error} <Button onClick={() => setRetry(n => n + 1)}>Try again</Button></p> : !state ?
      <p role="status">Checking subscription…</p> : <>
        <p role="status">{state.status === "paid" ? "Payment verified" :
          state.status === "refund_review" ? "Refunded payment — entitlement suspended pending review" :
          state.status === "expired" ? "Paid period ended" : state.requires_payment ? "Pending payment — site locked" : "Existing free access preserved"}
          {!state.requires_payment && state.status !== "none" && "; existing free access preserved"}.</p>
        {state.period_end && <p>Paid through: {new Date(state.period_end).toLocaleString("en-IN")}. This site’s renewal is independent of other sites.</p>}
        {state.subscription_status && <p>Subscription: {state.subscription_status}.</p>}
        <Button type="button" variant="secondary" disabled={busy} onClick={async () => {
          if (reconciling.current) return;
          reconciling.current = true; setBusy(true); setMessage("");
          try {
            const response = await fetch("/api/razorpay/test-entitlement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, projectId: project.id }) });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error ?? "Payment verification is unavailable.");
            setMessage(data.result === "awaiting_signed_evidence" ? "Waiting for a verified signed payment event. No new payment was made." : "Payment evidence checked. No new payment was made.");
            setRetry(n => n + 1);
          } catch (e) { setMessage(e instanceof Error ? e.message : "Payment verification is unavailable."); }
          finally { reconciling.current = false; setBusy(false); }
        }}>Check payment evidence</Button>
        {message && <p role="status">{message}</p>}
        {state.requires_payment && state.status === "none" && process.env.NEXT_PUBLIC_RAZORPAY_TEST_CHECKOUT_ENABLED === "true" &&
          <RazorpayTestCheckout organizationId={organizationId} projectId={project.id} siteCount={1} disabled={busy} onBusyChange={setBusy} />}
        {state.requires_payment && ["expired", "refund_review"].includes(state.status) &&
          <p>A new checkout will not be created for an existing subscription. Contact the company Super Admin for payment reconciliation.</p>}
      </>}
  </section>;
}

export function SiteSubscriptions({ organizationId, projects }: { organizationId: string; projects: Array<{ id: string; name: string }> }) {
  return <section className="content-section" aria-label="Site subscriptions">
    <h2>Site subscriptions — Test Mode</h2>
    <p>Each new site is ₹2,999/month including GST, with its own renewal date. No trial. Cancelling keeps access through its verified paid period. Existing free sites are unchanged.</p>
    {projects.map(project => <SiteSubscription key={`${organizationId}:${project.id}`} organizationId={organizationId} project={project} />)}
  </section>;
}
