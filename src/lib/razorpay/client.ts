import "server-only";
import { CancellationRejected } from "./cancellation-error";

export type RazorpaySubscription = {
  customer_id?: string;
  token_id?: string;
  card_mandate_id?: string;
  payment_method?: string;
  id: string;
  plan_id: string;
  status: string;
  quantity: number;
  current_start: number | null;
  current_end: number | null;
  charge_at: number | null;
  paid_count: number;
  created_at: number;
  notes: Record<string, string>;
  short_url?: string;
  has_scheduled_changes?: boolean;
  ended_at?: number | null;
  expire_by?: number | null;
};

export type RazorpayPayment = {
  customer_id?: string;
  token_id?: string;
  created_at?: number;
  id: string;
  status: string;
  amount: number;
  currency: string;
  captured: boolean;
  method: string;
  invoice_id: string | null;
  amount_refunded: number;
};

export type RazorpayPlan = {
  id: string;
  period: string;
  interval: number;
  item: { amount: number; currency: string };
};

export type RazorpayInvoice = {
  id: string; subscription_id: string; payment_id: string | null; status: string;
  currency: string; amount: number; amount_paid: number; amount_due: number;
  billing_start: number | null; billing_end: number | null;
  paid_at?: number | null;
  line_items: Array<{ type: string; quantity: number; unit_amount: number; amount: number; currency: string }>;
};
export type RazorpayRefund = { id: string; payment_id: string; amount: number; currency: string; status: "pending" | "processed" | "failed" };

function testCredentials() {
  const id = process.env.RAZORPAY_TEST_KEY_ID;
  const secret = process.env.RAZORPAY_TEST_KEY_SECRET;
  // This adapter cannot silently switch to real charges with live credentials.
  if (!/^rzp_test_[A-Za-z0-9]+$/.test(id ?? "") || !secret) {
    throw new Error("Razorpay Test Mode credentials are not configured.");
  }
  return { id, secret };
}

export function razorpayTestKeyId() {
  return testCredentials().id;
}

export class RazorpayTestRequestError extends Error {
  constructor(readonly status: number) {
    super(`Razorpay Test Mode request failed (${status}).`);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { id, secret } = testCredentials();
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    if (/\/(cancel|pause|resume)$/.test(path) && [400, 401, 403, 404, 422, 429].includes(response.status)) {
      throw new CancellationRejected("Razorpay rejected cancellation. No completion was recorded. Please retry after resolving the provider error.");
    }
    // Do not log response bodies or credentials from a payment provider.
    throw new RazorpayTestRequestError(response.status);
  }
  return response.json() as Promise<T>;
}

export function fetchTestSubscription(id: string) {
  if (!/^sub_[A-Za-z0-9]+$/.test(id)) throw new Error("Invalid subscription ID.");
  return request<RazorpaySubscription>(`subscriptions/${id}`);
}

export function fetchTestPayment(id: string) {
  if (!/^pay_[A-Za-z0-9]+$/.test(id)) throw new Error("Invalid payment ID.");
  return request<RazorpayPayment>(`payments/${id}`);
}

export type RazorpayToken = {
  id: string; method: string; recurring: boolean;
  recurring_details?: { status: string };
  card?: { last4?: string; network?: string };
  vpa?: string; bank?: string; bank_account?: { account_number?: string };
};

export function fetchTestToken(customer: string, token: string) {
  if (!/^cust_[A-Za-z0-9]+$/.test(customer) || !/^token_[A-Za-z0-9]+$/.test(token)) throw new Error("Invalid payment method binding.");
  return request<RazorpayToken>(`customers/${customer}/tokens/${token}`);
}

export function fetchTestPlan(id: string) {
  if (!/^plan_[A-Za-z0-9]+$/.test(id)) throw new Error("Invalid plan ID.");
  return request<RazorpayPlan>(`plans/${id}`);
}

export function fetchTestInvoice(id: string) {
  if (!/^inv_[A-Za-z0-9]+$/.test(id)) throw new Error("Invalid invoice ID.");
  return request<RazorpayInvoice>(`invoices/${id}`);
}

export function fetchTestRefund(id: string) {
  if (!/^rfnd_[A-Za-z0-9]+$/.test(id)) throw new Error("Invalid refund ID.");
  return request<RazorpayRefund>(`refunds/${id}`);
}

export function fetchTestInvoices(subscriptionId: string, skip = 0) {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId) || !Number.isSafeInteger(skip) || skip < 0) throw new Error("Invalid invoice cursor.");
  return request<{ items: RazorpayInvoice[] }>(`invoices?subscription_id=${subscriptionId}&count=10&skip=${skip}`);
}

export function cancelTestSubscription(subscriptionId: string) {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new Error("Invalid subscription ID.");
  // Never shorten an already verified paid interval, and never issue a refund.
  return request<RazorpaySubscription>(`subscriptions/${subscriptionId}/cancel`, {
    method: "POST", body: JSON.stringify({ cancel_at_cycle_end: true }),
  });
}

/** Only for an audited active subscription whose last paid period has already ended. */
export function endExpiredTestSubscription(subscriptionId: string) {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new Error("Invalid subscription ID.");
  return request<RazorpaySubscription>(`subscriptions/${subscriptionId}/cancel`, {
    method: "POST", body: JSON.stringify({ cancel_at_cycle_end: false }),
  });
}

export function createTestSubscription(input: {
  plan_id: string;
  quantity: number;
  total_count: number;
  expire_by?: number;
  notes?: Record<string, string>;
}) {
  if (!/^plan_[A-Za-z0-9]+$/.test(input.plan_id) ||
      !Number.isSafeInteger(input.quantity) || input.quantity < 1 ||
      !Number.isSafeInteger(input.total_count) || input.total_count < 1 ||
      (input.expire_by !== undefined && !Number.isSafeInteger(input.expire_by))) {
    throw new Error("Invalid subscription parameters.");
  }
  return request<RazorpaySubscription>("subscriptions", {
    method: "POST",
    body: JSON.stringify({ ...input, customer_notify: false }),
  });
}

/** Called only after a durable site lifecycle claim and verified site binding. */
export function changeTestSubscriptionHold(subscriptionId: string, action: "pause" | "resume" | "end") {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new Error("Invalid subscription ID.");
  return request<RazorpaySubscription>(`subscriptions/${subscriptionId}/${action === "end" ? "cancel" : action}`, {
    method: "POST", body: JSON.stringify(action === "pause" ? { pause_at: "now" } : action === "resume" ? { resume_at: "now" } : { cancel_at_cycle_end: false }),
  });
}
