export type SiteRenewalState = {
  projectId: string;
  completed: boolean;
  reopened: boolean;
  hasCompletion: boolean;
  periodEnd: string | null;
  requiresPayment: boolean;
  canTrack: boolean;
  deleting?: boolean;
  renewalNeeded: boolean;
  access?: string;
  nextPeriodStart?: string | null;
  nextPeriodEnd?: string | null;
  accessReason?: "refund_review" | "scheduled" | "no_current_period" | null;
  billingHold?: "pausing" | "paused" | "resuming" | "active" | "ending" | "ended" | null;
  billingHoldError?: string | null;
  originalBillingDate?: string | null;
  reportingStart?: string | null;
  reportingBasis?: "first_verified_paid_period" | "legacy_site_start" | null;
};

export function renewalState(value: unknown, projectId: string): SiteRenewalState {
  if (!value || typeof value !== "object") throw new Error("Site renewal could not be checked.");
  const state = value as SiteRenewalState;
  if (state.projectId !== projectId ||
      [state.completed, state.reopened, state.hasCompletion, state.requiresPayment, state.canTrack, state.renewalNeeded].some(v => typeof v !== "boolean") ||
      state.periodEnd !== null && (typeof state.periodEnd !== "string" || !Number.isFinite(Date.parse(state.periodEnd)))) {
    throw new Error("Site renewal could not be checked.");
  }
  if (state.nextPeriodStart != null && (typeof state.nextPeriodStart !== "string" || !Number.isFinite(Date.parse(state.nextPeriodStart))) ||
      state.nextPeriodEnd != null && (typeof state.nextPeriodEnd !== "string" || !Number.isFinite(Date.parse(state.nextPeriodEnd)) || !state.nextPeriodStart || Date.parse(state.nextPeriodEnd) <= Date.parse(state.nextPeriodStart)) ||
      state.accessReason != null && !["refund_review", "scheduled", "no_current_period"].includes(state.accessReason)) {
    throw new Error("Site renewal could not be checked.");
  }
  return state;
}

/** Informational only: future coverage never becomes a current access grant. */
export function prepaidCoverageMessage(state: Pick<SiteRenewalState, "nextPeriodStart" | "nextPeriodEnd">) {
  if (!state.nextPeriodStart) return null;
  const date = (value: string) => `${new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST`;
  return `Additional prepaid coverage: ${date(state.nextPeriodStart)}${state.nextPeriodEnd ? ` to ${date(state.nextPeriodEnd)}` : ""}. It becomes eligible only when that period begins; completion keeps the site read-only until reopened.`;
}

export function renewalMessage(state: SiteRenewalState) {
  if (state.billingHold && ["pausing", "resuming", "ending"].includes(state.billingHold)) return state.billingHoldError || "Billing confirmation is pending. This site remains read-only until the provider confirms the operation. Retry checks the existing request safely.";
  if (!state.requiresPayment) return "This site's existing free access is unchanged. No subscription will be started.";
  if (state.periodEnd && !state.renewalNeeded) {
    const lifecycle = state.billingHold
      ? " Renewing before expiry resumes the same subscription and its original renewal schedule, without another charge now or a changed paid expiry."
      : state.hasCompletion ? " This older cancellation cannot be undone. Reopening itself does not charge you or restart automatic billing." : "";
    return `Tracking ${state.completed ? "can resume" : "is available"} until ${new Date(state.periodEnd).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST using verified paid access.${lifecycle}`;
  }
  if (state.accessReason === "refund_review" || state.nextPeriodStart) return siteHistoryMessage(state);
  return "New tracking stays locked until a renewal payment is verified. Historical records remain available. Updating a payment method alone does not grant access.";
}

export function siteHistoryMessage(state?: SiteRenewalState) {
  if (state?.deleting) return "Site deletion is pending. New changes are blocked. Use My Sites → Manage site → Delete site to finish safely.";
  const reason = state?.accessReason === "refund_review"
    ? "The current paid period is suspended for refund review because of a separately recorded refund. Subscription cancellation does not issue a refund or remove remaining paid access."
    : "There is no current verified paid period.";
  const scheduled = state?.nextPeriodStart
    ? ` The next verified paid period begins ${new Date(state.nextPeriodStart).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST; it does not grant access before then.`
    : state?.accessReason === "refund_review" ? " New tracking remains locked while this period is suspended."
    : " A verified renewal payment is required to resume tracking.";
  const recovery = state?.accessReason === "refund_review"
    ? " Contact support to review the refunded payment. Reopening, checking payment evidence or updating a payment method does not clear this restriction."
    : "";
  return `${reason}${scheduled} Adding employees, creating, editing or deleting tracking entries, uploading attachments, and other site-data changes (including Project access) are unavailable. Records and attachments remain available as read-only history.${recovery}`;
}

/** Cancellation changes renewal only; access still comes from the shared site guard. */
export function cancellationAccessMessage(state: SiteRenewalState | null) {
  const policy = "Cancellation stops future renewals and does not issue a refund.";
  if (!state) return `${policy} Current site access is being checked; cancellation alone does not change it.`;
  if (state.completed) return `${policy} This site was separately marked completed and stays read-only until explicitly reopened.`;
  if (!state.canTrack) return `${policy} ${siteHistoryMessage(state)}`;
  if (!state.requiresPayment) return `${policy} Existing free-site access and permissions are unchanged.`;
  if (!state.periodEnd) return `${policy} Access remains subject to the site's verified paid period and permissions.`;
  return `${policy} Adding employees, assigning Project access, and creating or editing records remain available within your permissions until ${new Date(state.periodEnd).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST. After expiry, history remains available; further tracking requires a verified renewal payment. Complete site is a separate action that stops tracking immediately.`;
}

export function projectAssignmentRestriction(state: SiteRenewalState) {
  if (state.completed) return "Completed site: Project access cannot be changed. Reopen the site and ensure it has current verified paid access first. Existing history permissions are preserved.";
  return state.canTrack ? null : siteHistoryMessage(state);
}

export function replacementRestriction(state: SiteRenewalState) {
  if (state.accessReason === "refund_review") return "Renewal checkout is currently unavailable: the current period is suspended for refund review. Payment evidence can be checked, but a confirmed refund cannot be reversed by reopening or making another subscription.";
  if (state.nextPeriodStart) return "Renewal checkout is currently unavailable because this site already has a verified future paid period. Replacement requires the previous subscription and all its paid periods to have ended, preventing a duplicate charge.";
  if (!state.renewalNeeded) return "This site already has access. Another subscription is not needed.";
  return null;
}

/** Checkout must wait for a verified payment or a fully ended old mandate. */
export function stalledRenewalEligible(state: SiteRenewalState) {
  return state.requiresPayment && !state.completed && !state.deleting && !state.canTrack &&
    state.renewalNeeded && !state.nextPeriodStart && state.accessReason === "no_current_period" &&
    (!state.billingHold || state.billingHold === "active");
}

export function nextAccessCheck(state: SiteRenewalState, now = Date.now()) {
  const next = [state.periodEnd, state.nextPeriodStart].filter((date): date is string => !!date)
    .map(Date.parse).filter(time => time > now).sort((a, b) => a - b)[0];
  return next === undefined ? null : Math.min(next - now, 2_147_483_647);
}

/** A cached grant cannot outlive its verified end. A future start only triggers
 * a server check; the browser never grants a new paid period by itself. */
export function expireCachedSiteAccess(state: SiteRenewalState, now = Date.now()): SiteRenewalState {
  if (!state.requiresPayment || state.completed || !state.canTrack ||
      state.periodEnd && Date.parse(state.periodEnd) > now) return state;
  return { ...state, access: "history", canTrack: false, renewalNeeded: true,
    periodEnd: null, accessReason: "no_current_period" };
}
