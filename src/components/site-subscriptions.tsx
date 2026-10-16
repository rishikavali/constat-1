"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { entitlementFingerprint, verifiedSitePayment, notifySiteAccessChanged, onSiteAccessChanged } from "@/lib/site-access-refresh";
import { useStore } from "./store";
import { Button, Modal } from "./ui";
import { SiteActionMenu } from "./site-action-menu";
import { DeleteSiteButton } from "./delete-site";
import { SiteReadOnlyContext } from "./site-read-only";
import { RazorpayTestCheckout, useSiteCheckout } from "./razorpay-test-checkout";
import { billingUiMode, billingCheckoutVisible } from "@/lib/billing-mode";
import { cancellationAccessMessage, renewalState, siteHistoryMessage, replacementRestriction, type SiteRenewalState } from "@/lib/site-renewal";

type State = { status: string; effective_slots: number; period_end: string | null; subscription_status: string | null; requires_payment: boolean };
type Management = { result: string; subscriptionStatus?: string; nextRenewal?: string | null; cancellation?: string; more?: boolean; verified?: number; retryUrl?: string | null; replacementLinkId?: string | null };

export function SiteSubscription({ organizationId, project, actions, onPaid }: { organizationId: string; project: { id: string; name: string }; actions?: ReactNode; onPaid?: (projectId: string) => void }) {
  const { supabase } = useStore();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [message, setMessage] = useState("");
  const [management, setManagement] = useState<Management | null>(null);
  const [access, setAccess] = useState<SiteRenewalState | null>(null);
  const [accessError, setAccessError] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const reconciling = useRef(false);
  const request = useRef(0);
  const previous = useRef<{ projectId: string; fingerprint: string } | null>(null);
  useEffect(() => {
    if (!state?.requires_payment || !state.period_end) return;
    const remaining = Date.parse(state.period_end) - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setCheckedAt(Date.now()), Math.min(remaining, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [state, checkedAt]);
  const replacementBlocked = access?.projectId === project.id ? replacementRestriction(access) : "Checking current site access before renewal…";
  const checkout = useSiteCheckout({ organizationId, projectId: project.id, siteCount: 1,
    disabled: busy, onBusyChange: setBusy, replaceLinkId: confirmReplace ? management?.replacementLinkId ?? undefined : undefined });
  useEffect(() => {
    if (state && verifiedSitePayment(state)) onPaid?.(project.id);
  }, [state, project.id, onPaid]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    async function checkAccess() {
      try {
        const result = await supabase.rpc("project_renewal_status", { target_project_id: project.id });
        if (!active) return;
        if (result.error) throw new Error();
        setAccess(renewalState(result.data, project.id)); setAccessError(false);
      } catch { if (active) { setAccess(null); setAccessError(true); } }
    }
    void checkAccess();
    return () => { active = false; };
  }, [open, project.id, supabase, retry]);
  useEffect(() => {
    let active = true;
    const counter = request;
    async function load() {
      const id = ++counter.current;
      try {
        const deletion = await supabase.from("site_deletions").select("project_id").eq("project_id", project.id).maybeSingle();
        if (active && id === counter.current) setDeleting(!!deletion.data);
        const result = await supabase.rpc(billingUiMode === "live" ? "project_live_entitlement_status" : "project_test_entitlement_status", { target_project_id: project.id });
        if (!active || id !== counter.current) return;
        if (result.error || !result.data || typeof result.data !== "object" || Array.isArray(result.data)) throw new Error();
        const next = result.data as State;
        const fingerprint = entitlementFingerprint(next);
        const changed = previous.current?.projectId === project.id && previous.current.fingerprint !== fingerprint;
        previous.current = { projectId: project.id, fingerprint };
        setState(next); setCheckedAt(Date.now()); setError("");
        if (changed) notifySiteAccessChanged(project.id);
      } catch {
        if (active && id === counter.current) setError("Site subscription could not be checked.");
      }
    }
    void load();
    const unsubscribe = onSiteAccessChanged(id => { if (id === project.id) void load(); });
    const timer = window.setInterval(() => void load(), 5000);
    return () => { active = false; counter.current++; unsubscribe(); window.clearInterval(timer); };
  }, [project.id, supabase, retry]);
  async function manage(action: "status" | "recover" | "cancel") {
    if (reconciling.current) return;
    reconciling.current = true; setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/razorpay/${billingUiMode}-site-management`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, projectId: project.id, action }) });
      const data: Management & { error?: string } = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Subscription could not be checked.");
      if (action === "status") setManagement(data);
      if (action === "recover") setMessage(data.result === "checked"
        ? `Payment records checked. ${data.more ? "More history remains; check again to continue." : "No new payment was made."}`
        : data.result === "in_progress" ? "Another check is running. Try again shortly." : "No linked subscription yet. This site remains pending.");
      if (action === "cancel") {
        setConfirmCancel(false); setManagement(null);
        setMessage(data.result === "accepted" ? `Cancellation accepted for the end of the paid period. ${cancellationAccessMessage(access)}`
          : data.result === "already_ended" ? "This subscription has already ended."
            : "Cancellation was already requested. Check subscription details; an uncertain response needs support review.");
      }
      setRetry(n => n + 1);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Subscription could not be checked."); }
    finally { reconciling.current = false; setBusy(false); }
  }
  const summary = error ? <p role="alert">{error} <Button onClick={() => setRetry(n => n + 1)}>Try again</Button></p> : !state ?
    <p role="status">Checking subscription…</p> : <>
      <p role="status" className="site-subscription-status">{deleting ? "Deletion pending — changes blocked. Use Delete site to retry." : state.status === "paid" ? "Payment verified" :
        state.status === "refund_review" ? "Refunded payment — entitlement suspended pending review" :
        state.status === "expired" ? "Paid period ended" : state.requires_payment ? "Pending payment — site locked" : "Existing free access preserved"}
        {!state.requires_payment && state.status !== "none" && "; existing free access preserved"}.</p>
      {state.period_end && <p className="muted">Verified period ends: {new Date(state.period_end).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST.</p>}

    </>;
  return <section id={`subscription-${project.id}`} className="site-subscription" aria-label={`Subscription for ${project.name}`}>
    <div className="site-subscription-summary">{summary}</div>
    <div className="site-row-actions">
      <SiteReadOnlyContext.Provider value={deleting || !state || !!error || state.requires_payment &&
        !(state.status === "paid" && !!state.period_end && Date.parse(state.period_end) > checkedAt)}>
        <SiteActionMenu name={project.name}>
          <Button role="menuitem" type="button" variant="secondary" aria-haspopup="dialog" disabled={busy || !state || !!error || deleting} onClick={() => { setOpen(true); void manage("status"); }}>Manage subscription</Button>
          {deleting ? <p className="muted">Deletion pending. Retry below.</p> : actions}
          <hr role="separator" />
          <DeleteSiteButton project={{ ...project, organization_id: organizationId }} />
        </SiteActionMenu>
      </SiteReadOnlyContext.Provider>
    </div>
    <Modal open={open} onClose={() => { if (!busy) setOpen(false); }} title={`Subscription — ${project.name}`} description="Manage this site's subscription. Other sites are unaffected.">
      <div className="site-subscription-options">
        <div className="site-subscription-summary">{summary}{state?.subscription_status && <p className="muted">Subscription: {state.subscription_status}.</p>}</div>
        {access && access.projectId === project.id && !access.canTrack && !access.completed && <p className="info-note" role="status">{siteHistoryMessage(access)} Opening these payment options does not reopen a site, make a payment or restore tracking access.</p>}
        {accessError && <p role="alert">Current access could not be checked. Use Refresh subscription details to retry; do not assume tracking access has been restored.</p>}
        {access && !access.canTrack && replacementBlocked && <p role="status">{replacementBlocked}</p>}
        {access?.accessReason === "refund_review" && <Link href="/policies/support">Contact support about the refunded payment</Link>}
        {(!access || access.canTrack || access.completed) && <p>{cancellationAccessMessage(access)}</p>}
        {state && !error && <>
        <Button type="button" variant="secondary" disabled={busy} onClick={async () => {
          if (reconciling.current) return;
          reconciling.current = true; setBusy(true); setMessage("");
          try {
            const response = await fetch(`/api/razorpay/${billingUiMode}-entitlement`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, projectId: project.id }) });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error ?? "Payment verification is unavailable.");
            setMessage(data.result === "awaiting_signed_evidence" ? "Waiting for a verified signed payment event. No new payment was made." : "Payment evidence checked. No new payment was made.");
            setRetry(n => n + 1);
          } catch (e) { setMessage(e instanceof Error ? e.message : "Payment verification is unavailable."); }
          finally { reconciling.current = false; setBusy(false); }
        }}>Check payment evidence</Button>
        {message && <p role="status">{message}</p>}
        <div className="form-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void manage("recover")}>Recover missing payment updates</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void manage("status")}>Refresh subscription details</Button>
        </div>
        {management && <div>
          {management.replacementLinkId && state.requires_payment && state.status !== "paid" && billingCheckoutVisible && <div>
            <p>An ended subscription needs a new authorization. Choose your payment method in Razorpay checkout. The server will first verify that its invoices and all paid periods have ended. The new monthly cycle starts with the new paid subscription, not the old expiry; the unpaid gap is not charged. Access follows the verified paid invoice’s start and end dates, not when the webhook arrives. The same site and its history are preserved. Authorization or a payment-method update alone does not extend paid access.</p>
            {!confirmReplace ? <Button disabled={busy || !!replacementBlocked} onClick={() => setConfirmReplace(true)}>Replace ended subscription</Button> :
              <RazorpayTestCheckout controller={checkout} siteCount={1} disabled={busy || !!replacementBlocked} />}
          </div>}
          <p>Provider status: {management.subscriptionStatus ?? (management.result === "reservation_pending" ? "Checkout reservation needs support review" : "Not started")}.</p>
          {management.nextRenewal && management.cancellation === "none" && !["cancelled", "completed", "expired"].includes(management.subscriptionStatus ?? "") && <p>Next scheduled payment: {new Date(management.nextRenewal).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST.</p>}
          {management.cancellation && management.cancellation !== "none" && <p role="status">Cancellation: {management.cancellation === "review" || management.cancellation === "requested" ? "Awaiting provider confirmation — contact support; do not assume billing has stopped." : "Accepted for the end of the paid period."}</p>}
          {management.subscriptionStatus === "active" && management.cancellation === "none" && !confirmCancel &&
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmCancel(true)}>Cancel at period end</Button>}
          {management.subscriptionStatus === "active" && state.requires_payment && state.status !== "paid" && <p>The existing Razorpay subscription is still active. Replacement checkout is unavailable until it and all existing paid periods end. Cancelling does not remove a refund restriction or bring a future paid period forward.</p>}
          {["pending", "halted", "paused"].includes(management.subscriptionStatus ?? "") && <p>A failed payment does not extend access. Resolve the existing subscription; another subscription will not be created automatically. If Razorpay cannot offer a payment-method change, contact support.</p>}
          {management.retryUrl && <><a className="btn btn-secondary" href={management.retryUrl} target="_blank" rel="noopener noreferrer">Update payment method / resolve payment on Razorpay</a><p>Razorpay offers the methods supported for this subscription. Access changes only after a verified paid period.</p></>}
          {confirmCancel && <div role="group" aria-label="Confirm subscription cancellation">
            <p>Stop this site’s future renewals? {cancellationAccessMessage(access)} Other sites and saved records are unchanged.</p>
            <Button type="button" disabled={busy} onClick={() => void manage("cancel")}>Confirm period-end cancellation</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmCancel(false)}>Keep subscription</Button>
          </div>}
        </div>}
        {state.requires_payment && state.status === "none" && !confirmReplace && billingCheckoutVisible &&
          <RazorpayTestCheckout controller={checkout} siteCount={1} disabled={busy} />}
        {state.requires_payment && ["expired", "refund_review"].includes(state.status) &&
          <p>Manage the existing subscription first. Only a verified ended subscription can be replaced; a pending or halted mandate cannot be charged again through a new checkout.</p>}
        </>}
      </div>
    </Modal>
  </section>;
}
