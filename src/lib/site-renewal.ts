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
};

export function renewalState(value: unknown, projectId: string): SiteRenewalState {
  if (!value || typeof value !== "object") throw new Error("Site renewal could not be checked.");
  const state = value as SiteRenewalState;
  if (state.projectId !== projectId ||
      [state.completed, state.reopened, state.hasCompletion, state.requiresPayment, state.canTrack, state.renewalNeeded].some(v => typeof v !== "boolean") ||
      state.periodEnd !== null && (typeof state.periodEnd !== "string" || !Number.isFinite(Date.parse(state.periodEnd)))) {
    throw new Error("Site renewal could not be checked.");
  }
  return state;
}

export function renewalMessage(state: SiteRenewalState) {
  if (!state.requiresPayment) return "This site's existing free access is unchanged. No subscription will be started.";
  if (state.periodEnd && !state.renewalNeeded) return `Tracking is available until ${new Date(state.periodEnd).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST using verified paid access. Reopening itself does not charge you or restart automatic billing.`;
  return "New tracking stays locked until a renewal payment is verified. Historical records remain available. Updating a payment method alone does not grant access.";
}
