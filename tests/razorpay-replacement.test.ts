import { describe, expect, it, vi } from "vitest";
import { replacementFacts, stalledActiveFacts } from "@/lib/razorpay/replacement";
import { endStalledSubscription } from "@/lib/razorpay/management";
import * as f from "./fixtures/razorpay";
const now = Date.parse("2026-03-01T00:00:00Z");
const provider = () => ({
  subscription: vi.fn().mockResolvedValue({ ...f.subscription, status: "cancelled", ended_at: f.invoice.billing_end }),
  plan: vi.fn().mockResolvedValue(f.plan), invoice: vi.fn().mockResolvedValue(f.invoice),
  invoices: vi.fn().mockResolvedValue({ items: [f.invoice] }), payment: vi.fn().mockResolvedValue(f.payment),
});
describe("ended-site replacement evidence", () => {
  it("accepts only the exact ended subscription after complete paid history", async () => {
    expect((await replacementFacts(f.link, provider(), () => now)).facts).toMatchObject({ subscription:f.subscription.id, latest_paid_end:f.invoice.billing_end, invoices_checked:true });
  });
  it.each(["active", "pending", "halted", "authenticated", "paused", "created"])("does not replace %s mandates", async status => {
    const p=provider(); p.subscription.mockResolvedValue({ ...f.subscription,status });
    await expect(replacementFacts(f.link,p,()=>now)).rejects.toThrow(); expect(p.invoices).not.toHaveBeenCalled();
  });
  it("rejects future paid periods, unknown end dates and mismatched company notes", async () => {
    for(const patch of [{ ended_at:null }, { current_end:now/1000+1 }, { notes:{} }]) {
      const p=provider(); p.subscription.mockResolvedValue({ ...f.subscription,status:"completed",ended_at:f.invoice.billing_end,...patch });
      await expect(replacementFacts(f.link,p,()=>now)).rejects.toThrow();
    }
  });
  it("supports an expired unused checkout but never guesses an expiry", async () => {
    const p=provider(); p.subscription.mockResolvedValue({...f.subscription,status:"expired",paid_count:0,current_end:null,expire_by:now/1000-10});p.invoices.mockResolvedValue({items:[]});
    expect((await replacementFacts(f.link,p,()=>now)).facts.latest_paid_end).toBe(0);
    p.subscription.mockResolvedValue({...f.subscription,status:"expired",paid_count:0,current_end:null});
    await expect(replacementFacts(f.link,p,()=>now)).rejects.toThrow();
  });
  it("rejects incomplete, foreign, repeated or unpaid invoice histories", async () => {
    for(const items of [[],[{...f.invoice,subscription_id:"sub_Other"}],[f.invoice,f.invoice]]){
      const p=provider();p.invoices.mockResolvedValue({items});await expect(replacementFacts(f.link,p,()=>now)).rejects.toThrow();
    }
    const p=provider();p.invoice.mockResolvedValue({...f.invoice,status:"issued"});await expect(replacementFacts(f.link,p,()=>now)).rejects.toThrow();
  });
  it("preserves refunded history and refuses authorization-only or stale reads", async () => {
    const p=provider();p.payment.mockResolvedValue({...f.payment,status:"refunded",amount_refunded:299900});
    await expect(replacementFacts(f.link,p,()=>now)).resolves.toBeTruthy();
    p.payment.mockResolvedValue({...f.payment,status:"authorized",captured:false});await expect(replacementFacts(f.link,p,()=>now)).rejects.toThrow();
    await expect(replacementFacts(f.link,provider(),vi.fn().mockReturnValueOnce(now).mockReturnValue(now+121000))).rejects.toThrow();
  });
});

describe("stalled active subscription recovery", () => {
  const active = () => {
    const p = provider();
    p.subscription.mockResolvedValue({ ...f.subscription, status: "active" });
    return p;
  };
  it("accepts only a past paid cycle with complete provider history", async () => {
    await expect(stalledActiveFacts(f.link, active(), () => now)).resolves.toEqual({
      subscriptionId: f.subscription.id, latestPaidEnd: f.invoice.billing_end,
    });
  });
  it.each(["pending", "halted", "cancelled", "completed", "expired"])("does not end a %s subscription", async status => {
    const p = active(); p.subscription.mockResolvedValue({ ...f.subscription, status });
    await expect(stalledActiveFacts(f.link, p, () => now)).rejects.toThrow();
    expect(p.invoices).not.toHaveBeenCalled();
  });
  it("rejects future paid coverage, scheduled changes, and an incomplete or unpaid renewal", async () => {
    const future = active(); future.subscription.mockResolvedValue({ ...f.subscription, current_end: now / 1000 + 60 });
    await expect(stalledActiveFacts(f.link, future, () => now)).rejects.toThrow();
    const scheduled = active(); scheduled.subscription.mockResolvedValue({ ...f.subscription, has_scheduled_changes: true });
    await expect(stalledActiveFacts(f.link, scheduled, () => now)).rejects.toThrow();
    const missing = active(); missing.invoices.mockResolvedValue({ items: [] });
    await expect(stalledActiveFacts(f.link, missing, () => now)).rejects.toThrow();
    const unpaid = active(); unpaid.invoices.mockResolvedValue({ items: [f.invoice, { ...f.invoice, id: "inv_Next", status: "issued" }] });
    await expect(stalledActiveFacts(f.link, unpaid, () => now)).rejects.toThrow();
  });
  it("does not end an active subscription whose only payment was refunded", async () => {
    const refunded = active();
    refunded.payment.mockResolvedValue({ ...f.payment, status: "refunded", amount_refunded: 299900 });
    await expect(stalledActiveFacts(f.link, refunded, () => now)).rejects.toThrow("Invoice payment needs review");
  });
  it("claims and immediately ends only an already expired paid cycle", async () => {
    const p = active();
    const store = { request: vi.fn().mockResolvedValue(true), finish: vi.fn().mockResolvedValue(undefined) };
    const cancel = vi.fn().mockResolvedValue({ ...f.subscription, status: "cancelled" });
    await expect(endStalledSubscription(f.link, "actor", store, { subscription: p.subscription, plan: p.plan, cancel }, () => now)).resolves.toBe("accepted");
    expect(cancel).toHaveBeenCalledOnce();
    expect(store.finish).toHaveBeenCalledWith(f.link.id, true);
    store.request.mockResolvedValue(false);
    await expect(endStalledSubscription(f.link, "actor", store, { subscription: p.subscription, plan: p.plan, cancel }, () => now)).resolves.toBe("already_requested");
    expect(cancel).toHaveBeenCalledOnce();
    const future = active();
    future.subscription.mockResolvedValue({ ...f.subscription, status: "active", current_end: now / 1000 + 60 });
    await expect(endStalledSubscription(f.link, "actor", store, { subscription: future.subscription, plan: future.plan, cancel }, () => now)).rejects.toThrow();
    expect(cancel).toHaveBeenCalledOnce();
  });
});
