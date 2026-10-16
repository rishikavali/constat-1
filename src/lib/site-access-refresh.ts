const eventName = "constat:site-access-changed";

/** Invalidates only the affected site's UI; access is always re-read from the server. */
export function notifySiteAccessChanged(projectId: string) {
  window.dispatchEvent(new CustomEvent(eventName, { detail: projectId }));
}
export function onSiteAccessChanged(listener: (projectId: string) => void) {
  const handler = (event: Event) => {
    const projectId = (event as CustomEvent<unknown>).detail;
    if (typeof projectId === "string" && projectId) listener(projectId);
  };
  window.addEventListener(eventName, handler);
  return () => window.removeEventListener(eventName, handler);
}

/** Provider/mandate status alone does not change paid access. */
export function entitlementFingerprint(state: { status: string; effective_slots: number; period_end: string | null; requires_payment: boolean }) {
  return JSON.stringify([state.status, state.effective_slots, state.period_end, state.requires_payment]);
}
