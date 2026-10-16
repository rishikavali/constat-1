import { CancellationRejected } from "./razorpay/cancellation-error";

export type DeletionSubscription = {
  key: string; mode: "test" | "live"; linkId: string; subscriptionId: string;
  planId: string; quantity: number; dispatched: boolean; confirmed: boolean;
};
export type SiteDeletion = {
  project_id: string; organization_id: string; actor_id: string; site_name: string;
  subscriptions: DeletionSubscription[]; started_at: string; deleted_at: string | null;
};
export const endedSubscription = (status: string) => ["cancelled", "completed", "expired"].includes(status);

/** The durable claim precedes the provider POST. Unknown results are GET-only
 * on retries; only an explicit provider rejection permits another POST. */
export async function stopDeletionSubscription(link: DeletionSubscription, io: {
  read: () => Promise<{ status: string }>;
  cancel: () => Promise<unknown>;
  claim: () => Promise<boolean>;
  rejected: () => Promise<void>;
  confirm: (status: string) => Promise<void>;
}) {
  if (link.confirmed) return;
  let current = await io.read();
  if (!endedSubscription(current.status)) {
    if (link.dispatched || !await io.claim()) throw new Error("Cancellation confirmation is pending. The site has not been deleted. Retry checks Razorpay without sending another uncertain cancellation.");
    try { await io.cancel(); }
    catch (error) {
      if (error instanceof CancellationRejected) {
        await io.rejected();
        throw new Error("Razorpay rejected cancellation. The site has not been deleted. Retry after resolving the subscription error.");
      }
      throw new Error("Razorpay cancellation could not be confirmed. The site has not been deleted. Retry checks its status safely; contact support if it remains pending.");
    }
    current = await io.read();
  }
  if (!endedSubscription(current.status)) throw new Error("Razorpay has not confirmed that billing ended. The site has not been deleted. Retry checks its status.");
  await io.confirm(current.status);
}
