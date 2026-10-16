export type SiteRenewalState = {
  projectId: string;
  completed: boolean;
  reopened: boolean;
  hasCompletion: boolean;
  periodEnd: string | null;
  requiresPayment: boolean;
  canTrack: boolean;
  renewalNeeded: boolean;
  access?: string;
  nextPeriodStart?: string | null;
  accessReason?: "refund_review" | "scheduled" | "no_current_period" | null;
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
      state.accessReason != null && !["refund_review", "scheduled", "no_current_period"].includes(state.accessReason)) {
    throw new Error("Site renewal could not be checked.");
  }
  return state;
}

export function renewalMessage(state: SiteRenewalState) {
  if (!state.requiresPayment) return "This site's existing free access is unchanged. No subscription will be started.";
  if (state.periodEnd && !state.renewalNeeded) return `Tracking is available until ${new Date(state.periodEnd).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST using verified paid access. Reopening itself does not charge you or restart automatic billing.`;
  return "New tracking stays locked until a renewal payment is verified. Historical records remain available. Updating a payment method alone does not grant access.";
}

export function siteHistoryMessage(state?: SiteRenewalState) {
  const reason = state?.accessReason === "refund_review"
    ? "The current paid period is suspended for refund review."
    : "There is no current verified paid period.";
  const scheduled = state?.nextPeriodStart
    ? ` The next verified paid period begins ${new Date(state.nextPeriodStart).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST; it does not grant access before then.`
    : " A verified renewal payment is required to resume tracking.";
  return `${reason}${scheduled} Records and attachments remain available as read-only history.`;
}

export function nextAccessCheck(state: SiteRenewalState, now = Date.now()) {
  const next = [state.periodEnd, state.nextPeriodStart].filter((date): date is string => !!date)
    .map(Date.parse).filter(time => time > now).sort((a, b) => a - b)[0];
  return next === undefined ? null : Math.min(next - now + 50, 2_147_483_647);
}
