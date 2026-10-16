import type { RazorpaySubscription } from "./razorpay/client";
import { CancellationRejected } from "./razorpay/cancellation-error";

export type SubscriptionHold = {
  project_id: string; organization_id: string; payment_mode: "test" | "live";
  link_id: string; subscription_id: string; generation: string;
  phase: "pausing" | "paused" | "resuming" | "active" | "ending" | "ended";
  operation_id: string; dispatched: boolean; period_start: string; period_end: string;
  next_charge_at: string; paid_count: number; actor: string; last_error: string | null; updated_at: string;
};
export const providerTime = (seconds: number | null) => seconds ? new Date(seconds * 1000).toISOString() : null;
export function holdFacts(s: RazorpaySubscription) {
  return { subscription: s.id, status: s.status, start: providerTime(s.current_start), end: providerTime(s.current_end),
    charge: providerTime(s.charge_at), paidCount: s.paid_count };
}
export function holdConfirmed(h: SubscriptionHold, s: RazorpaySubscription, now = Date.now()) {
  if (s.id !== h.subscription_id) return false;
  if (h.phase === "ending") return Date.parse(h.period_end) <= now && ["cancelled", "completed", "expired"].includes(s.status);
  const sameCycle = s.current_start! * 1000 === Date.parse(h.period_start) && s.current_end! * 1000 === Date.parse(h.period_end) && s.paid_count === h.paid_count;
  if (h.phase === "resuming" && h.dispatched && now >= Date.parse(h.period_end)) {
    // Resolve an already sent request without granting time or cancelling a
    // resumed subscription. Paid access still comes only from invoice evidence.
    return ["cancelled", "completed", "expired"].includes(s.status) || s.status === "active" && (
      sameCycle && s.charge_at! * 1000 === Date.parse(h.next_charge_at) ||
      s.current_start! * 1000 >= Date.parse(h.period_end) && s.current_end! > s.current_start! &&
      s.paid_count > h.paid_count && s.charge_at === s.current_end);
  }
  return sameCycle && (h.phase === "pausing" ? s.status === "paused" && s.charge_at === null
    : h.phase === "resuming" && now < Date.parse(h.period_end) && s.status === "active" && s.charge_at! * 1000 === Date.parse(h.next_charge_at));
}

/** A durable dispatch claim is never stolen after a timeout. A retry reconciles
 * an uncertain result with GET, so an old request cannot mutate a later cycle. */
export async function settleSubscriptionHold(h: SubscriptionHold, io: {
  read(): Promise<RazorpaySubscription>;
  dispatch(): Promise<boolean>;
  mutate(action: "pause" | "resume" | "end"): Promise<RazorpaySubscription>;
  finish(s: RazorpaySubscription): Promise<SubscriptionHold>;
  fail(rejected: boolean): Promise<void>;
}, now = Date.now) {
  if (["paused", "active", "ended"].includes(h.phase)) return h;
  const before = await io.read();
  if (before.id !== h.subscription_id) throw new Error("Site subscription binding mismatch.");
  if (h.dispatched) {
    if (holdConfirmed(h, before, now())) return io.finish(before);
    throw new Error("Provider confirmation is pending. The site stays read-only. Retry checks status without sending another billing request.");
  }
  const allowed = h.phase === "pausing" ? before.status === "active" && now() < Date.parse(h.period_end)
    : h.phase === "resuming" ? before.status === "paused" && now() < Date.parse(h.period_end)
    : before.status === "paused" && now() >= Date.parse(h.period_end);
  if (!allowed && !holdConfirmed(h, before, now())) throw new Error("The subscription changed. No billing request was sent; review its current status.");
  if (!await io.dispatch()) throw new Error("Another billing operation is in progress. Retry to check its result.");
  if (holdConfirmed(h, before, now())) return io.finish(before);
  if (h.phase === "resuming" && now() >= Date.parse(h.period_end)) {
    // This owner has not sent a provider request. Releasing its claim is safe.
    await io.fail(true);
    throw new Error("The paid period ended before resumption. Retry renewal to end the paused subscription and continue to payment.");
  }
  let confirmed: RazorpaySubscription;
  try {
    confirmed = await io.mutate(h.phase === "pausing" ? "pause" : h.phase === "resuming" ? "resume" : "end");
  } catch (error) {
    await io.fail(error instanceof CancellationRejected);
    throw new Error(error instanceof CancellationRejected ? "Razorpay rejected the request. The site remains read-only; retry is available."
      : "Provider confirmation is pending. The site remains read-only; retry checks status without repeating the request.");
  }
  if (!holdConfirmed({ ...h, dispatched: true }, confirmed, now())) {
    await io.fail(false);
    throw new Error("The original billing schedule was not confirmed. The site remains read-only; retry checks provider status.");
  }
  return io.finish(confirmed);
}
