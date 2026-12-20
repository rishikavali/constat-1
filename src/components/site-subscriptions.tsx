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
import { SITE_MONTHLY_PRICE_LABEL } from "@/lib/company-billing";
import { billingDate, siteBillingDisplay, type SubscriptionDetails } from "@/lib/site-billing-display";
import { PaymentMethod, usePaymentMethod } from "./payment-method";
import { SiteBillingSummary, SiteStatusBadge } from "./site-billing-summary";
import { SiteSubscriptionDates } from "./site-start-date";
import type { SiteStartDate } from "@/lib/site-start-date";
import { useSubscriptionDetails } from "./use-subscription-details";
import { renewalState, replacementRestriction, prepaidCoverageMessage, stalledRenewalEligible, type SiteRenewalState } from "@/lib/site-renewal";

type State = { status: string; effective_slots: number; period_end: string | null; subscription_status: string | null; requires_payment: boolean };
type Management = SubscriptionDetails;

export function SiteSubscription({ organizationId, project, firstPayment, retryDates, actions, setupAction, onPaid, dateCell, statusNote }: {
  organizationId: string; project: { id: string; name: string }; actions?: (hasSetupAction: boolean) => ReactNode; setupAction?: ReactNode;
  firstPayment?: SiteStartDate; retryDates: () => void;
  onPaid?: (projectId: string) => void; dateCell?: ReactNode; statusNote?: ReactNode;
}) {
  const { supabase } = useStore();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [message, setMessage] = useState("");
  const paymentMethod = usePaymentMethod(organizationId, project.id, open && !!state?.requires_payment, setBusy);
  const provider = useSubscriptionDetails(organizationId, project.id, !!state?.requires_payment);
  const management = provider.details;
  const [access, setAccess] = useState<SiteRenewalState | null>(null);
  const [accessError, setAccessError] = useState(false);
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
  const canContinuePayment = !!state?.requires_payment && state.status !== "paid" && !deleting &&
    !replacementBlocked && management?.subscriptionStatus === "created" && billingCheckoutVisible;
  const checkout = useSiteCheckout({ organizationId, projectId: project.id, siteName: project.name, siteCount: 1,
    disabled: busy, onBusyChange: setBusy, replaceLinkId: confirmReplace ? management?.replacementLinkId ?? undefined : undefined });
  useEffect(() => {
    if (state && verifiedSitePayment(state)) onPaid?.(project.id);
  }, [state, project.id, onPaid]);
  useEffect(() => {
    let active = true;
    const counter = request;
    async function load() {
      const id = ++counter.current;
      try {
        const deletion = await supabase.from("site_deletions").select("project_id").eq("project_id", project.id).maybeSingle();
        if (active && id === counter.current) setDeleting(!!deletion.data);
        const accessResult = await supabase.rpc("project_renewal_status", { target_project_id: project.id });
        if (!active || id !== counter.current) return;
        setAccessError(!!accessResult.error);
        setAccess(accessResult.error ? null : renewalState(accessResult.data, project.id));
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
  async function recoverPayment() {
    if (reconciling.current) return;
    reconciling.current = true; setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/razorpay/${billingUiMode}-site-management`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, projectId: project.id, action: "recover" }) });
      const data: Management & { error?: string; verified?: number } = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Subscription could not be checked.");
      setMessage(data.result === "checked"
        ? `Payment status refreshed. ${data.more ? "Another refresh is needed to finish checking." : "Existing provider invoices were checked; no payment was initiated."}`
        : data.result === "in_progress" ? "Another check is running. Try again shortly." : "No linked subscription yet. This site remains pending.");
      await provider.refresh();
      setRetry(n => n + 1);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Subscription could not be checked."); }
    finally { reconciling.current = false; setBusy(false); }
  }
  const display = access ? siteBillingDisplay(access, management, checkedAt) : null;
  const paymentMethodNeedsRefresh = !!paymentMethod.error ||
    ["open", "pending", "review"].includes(paymentMethod.details?.result ?? "") ||
    !!paymentMethod.details?.restriction;
  const summary = error || accessError ? <p role="alert">Site status could not be checked. <Button onClick={() => setRetry(n => n + 1)}>Try again</Button></p>
    : display ? <SiteBillingSummary display={display} /> : <p role="status">Checking subscription…</p>;
  const rowStatus = error || accessError ? summary
    : display ? <SiteStatusBadge display={display} /> : <p role="status">Checking subscription…</p>;
  async function refreshPayment() {
    // Keep both existing signed-event settlement and provider reconciliation.
    // Neither operation creates a payment or a subscription.
    if (reconciling.current) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/razorpay/${billingUiMode}-entitlement`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, projectId: project.id }) });
      if (!response.ok) throw new Error("Signed payment evidence could not be checked.");
    } catch {
      setMessage("Payment status could not be refreshed. Please try again.");
      return;
    } finally { setBusy(false); }
    await recoverPayment();
    await paymentMethod.refresh();
  }
  async function prepareRenewal() {
    if (busy || reconciling.current) return;
    reconciling.current = true; setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/razorpay/${billingUiMode}-site-management`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, projectId: project.id, action: "prepare_renewal" }) });
      const data: { result?: string; error?: string } = await response.json();
      if (!response.ok) throw new Error(data.error || "The old subscription could not be resolved. No new checkout was started.");
      setMessage(data.result === "payment_reconciled"
        ? "A verified payment was found. Site access is being refreshed; no new subscription was started."
        : data.result === "check_pending" ? "Payment history is still being checked. Refresh status before trying again."
        : data.result === "accepted" || data.result === "already_ended"
          ? "The old subscription is ending. Refresh payment status; Renew site will become available after Razorpay confirms it has ended."
          : data.result === "already_requested"
            ? "A prior cancellation request is still in its review window. Wait one minute from that request, then refresh status before retrying. No new checkout was started."
            : "The old subscription needs review before renewal. No new checkout was started.");
      await provider.refresh(); setRetry(n => n + 1);
    } catch (e) { setMessage(e instanceof Error ? e.message : "The old subscription could not be resolved. No new checkout was started."); }
    finally { reconciling.current = false; setBusy(false); }
  }
  const statusView = <div className="site-subscription-summary">{rowStatus}{statusNote}</div>;
  const readOnly = deleting || !state || !!error || state.requires_payment &&
    !(state.status === "paid" && !!state.period_end && Date.parse(state.period_end) > checkedAt);
  // The menu's checklist does not require the additional canTrack lookup.
  const hasSetupAction = !!setupAction && !!access?.canTrack && !readOnly;
  const actionsView = <div className="site-row-actions">
      {display?.label === "Expired — read-only" && <Button type="button" variant="secondary" disabled={busy || !!error || accessError || deleting}
        onClick={() => { setOpen(true); setMessage(""); void provider.refresh(); }}>Review renewal</Button>}
      <SiteReadOnlyContext.Provider value={readOnly}>
        {hasSetupAction && setupAction}
        <SiteActionMenu name={project.name}>
          <Button role="menuitem" type="button" variant="secondary" aria-haspopup="dialog" disabled={busy || !state || !!error || deleting} onClick={() => { setOpen(true); setMessage(""); void provider.refresh(); }}>Manage subscription</Button>
          {deleting ? <p className="muted">Deletion pending. Retry below.</p> : actions?.(hasSetupAction)}
          <hr role="separator" />
          <DeleteSiteButton project={{ ...project, organization_id: organizationId }} />
        </SiteActionMenu>
      </SiteReadOnlyContext.Provider>
    </div>;
  const managementDialog = <Modal open={open} onClose={() => { if (!busy) setOpen(false); }} title={`Subscription — ${project.name}`} description="Manage this site's subscription. Other sites are unaffected.">
      <div className="site-subscription-options">
        {summary}
        {access?.requiresPayment && <p><strong>{SITE_MONTHLY_PRICE_LABEL}</strong></p>}
        {access && !error && !accessError && <SiteSubscriptionDates reportingStart={access.reportingStart} firstPayment={firstPayment} retry={retryDates} />}
        {display?.nextPayment && display.accessEnd && <p>Paid access until {billingDate(display.accessEnd)}.</p>}
        {access && prepaidCoverageMessage(access) && <p>{prepaidCoverageMessage(access)}</p>}
        {provider.error && <p role="alert">Renewal details could not be loaded. Your access status is shown above.</p>}
        {message && <p role="status">{message}</p>}
        {access?.accessReason === "refund_review" && <Link href="/policies/support">Contact support</Link>}
        {state && !error && <>
          {(display?.refreshUseful || provider.error || accessError || paymentMethodNeedsRefresh) && <Button type="button" variant="secondary" disabled={busy} onClick={() => void refreshPayment()}>Refresh payment status</Button>}
          {access && management?.stalledActive && stalledRenewalEligible(access) && !management.replacementLinkId && !management.retryUrl && <div>
            <p>Check for a recent payment using Refresh payment status. If access is still expired, prepare renewal below.</p>
            <p className="muted">Preparation checks for missed payments, then ends the old subscription so you can renew. It does not take a payment. Your saved records are preserved.</p>
            {management.cancellation === "review" && <p>The previous end-of-cycle request did not complete. This action rechecks the provider and ends the expired mandate immediately if it is still active.</p>}
            <Button type="button" disabled={busy} onClick={() => void prepareRenewal()}>{management.cancellation === "review" ? "Complete renewal preparation" : "Prepare renewal"}</Button>
          </div>}
          {management?.replacementLinkId && state.requires_payment && state.status !== "paid" && billingCheckoutVisible && !replacementBlocked && <div>
            <p>A new payment starts a new monthly period for this site. Your history is preserved; the inactive gap is not charged.</p>
            {!confirmReplace ? <Button disabled={busy} onClick={() => setConfirmReplace(true)}>Renew site</Button> :
              <RazorpayTestCheckout controller={checkout} siteCount={1} disabled={busy} />}
          </div>}
          {canContinuePayment && <div>
            <p>This site already has a {billingUiMode === "test" ? "Test Mode" : "Live Mode"} subscription awaiting its first payment. Continue the same checkout; no new subscription will be created.</p>
            <RazorpayTestCheckout controller={checkout} siteCount={1} disabled={busy} continuePayment />
          </div>}
          {state.requires_payment && state.status !== "paid" && !canContinuePayment &&
            management?.subscriptionStatus === "authenticated" && <p role="status">Razorpay has authorized this subscription, but its first monthly payment is not yet verified. Refresh payment status; tracking remains read-only.</p>}
          {state.requires_payment && state.status !== "paid" && !canContinuePayment && !management?.stalledActive && !management?.replacementLinkId && !management?.retryUrl &&
            management?.subscriptionStatus === "active" && <p role="status">Razorpay reports this subscription as active, but paid access has not been verified. Refresh payment status; tracking remains read-only.</p>}
          {state.requires_payment && management?.result === "reservation_pending" &&
            <p role="alert">Checkout creation is still pending. Refresh payment status; if it remains pending, contact support to reconcile this site before retrying.</p>}
          {access && !access.canTrack && !access.completed && access.nextPeriodStart && <p>No additional payment is needed for the scheduled period.</p>}
          {management?.retryUrl && <a className="btn btn-secondary" href={management.retryUrl} target="_blank" rel="noopener noreferrer">Review overdue payment</a>}
          {access && stalledRenewalEligible(access) && management?.cancellation && management.cancellation !== "none" && !management.stalledActive && !management.replacementLinkId &&
            <p>{management.cancellation === "accepted"
              ? "The old subscription is ending. Renew site will become available after Razorpay confirms it has ended."
              : "The old subscription needs provider review before another checkout can start. Refresh payment status or contact support."}</p>}
          {access && !access.canTrack && !access.completed && !access.nextPeriodStart && access.accessReason !== "refund_review" && management && !management.stalledActive &&
            !management.replacementLinkId && !management.retryUrl && !canContinuePayment &&
            !["created", "authenticated", "active"].includes(management.subscriptionStatus ?? "") &&
            (!management.cancellation || management.cancellation === "none") && management.result === "status" && <p>Renewal is not yet available for this subscription. Refresh payment status or <Link href="/policies/support">contact support</Link>.</p>}
          {state.requires_payment && state.status === "none" && !access?.completed && !confirmReplace &&
            management?.result === "not_started" && billingCheckoutVisible &&
            <RazorpayTestCheckout controller={checkout} siteCount={1} disabled={busy} />}
        </>}
        {state?.requires_payment && (access?.canTrack
          ? <PaymentMethod controller={paymentMethod} showRefresh={false} />
          : <details className="site-payment-details"><summary>Payment method</summary>
            <PaymentMethod controller={paymentMethod} showRefresh={false} /></details>)}
      </div>
    </Modal>;
  if (dateCell) return <>
    <td id={`subscription-${project.id}`} className="site-status-cell">{statusView}</td>
    {dateCell}
    <td className="site-actions-cell">{actionsView}</td>
    {managementDialog}
  </>;
  return <section id={`subscription-${project.id}`} className="site-subscription" aria-label={`Subscription for ${project.name}`}>
    {statusView}{actionsView}{managementDialog}
  </section>;
}
