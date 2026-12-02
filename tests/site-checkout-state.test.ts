import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Dispatch, SetStateAction } from "react";
const h=vi.hoisted(()=>({slots:[] as unknown[],cursor:0,fetch:vi.fn(),busy:vi.fn(),restore:vi.fn()}));
vi.mock('react',async importOriginal=>({...await importOriginal<typeof import('react')>(),
 useState:<S,>(initial:S|(()=>S)):[S,Dispatch<SetStateAction<S>>]=>{
  const index=h.cursor++;if(!(index in h.slots))h.slots[index]=typeof initial==='function'?(initial as ()=>S)():initial;
  return [h.slots[index] as S,(next)=>{h.slots[index]=typeof next==='function'?(next as (s:S)=>S)(h.slots[index] as S):next;}];
 },
 useRef:<S,>(initial:S)=>{const index=h.cursor++;if(!(index in h.slots))h.slots[index]={current:initial};return h.slots[index] as {current:S};},
}));
vi.mock('@/lib/billing-mode',()=>({billingUiMode:'test',billingCheckoutVisible:true}));
vi.mock('../src/components/ui',()=>({Button:()=>null,useExternalDialogHandoff:()=>null}));
vi.mock('sonner',()=>({toast:{info:vi.fn(),error:vi.fn()}}));
import {useSiteCheckout} from '../src/components/razorpay-test-checkout';
type Options={description:string;handler:(r:{razorpay_payment_id:string;razorpay_subscription_id:string;razorpay_signature:string})=>void;modal:{ondismiss:()=>void}};
let options:Options;
function renderCheckout(projectId='site',siteName='QA Site') {
 h.cursor=0;
 // This harness supplies mocked React hooks to model owner state across child unmounts.
 // eslint-disable-next-line react-hooks/rules-of-hooks
 return useSiteCheckout({organizationId:'org',projectId,siteName,siteCount:1,disabled:false,onBusyChange:h.busy});
}
const response=(body:object,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
const returned=()=>options.handler({razorpay_payment_id:'pay_fixture',razorpay_subscription_id:'sub_fixture',razorpay_signature:'fixture'});
beforeEach(()=>{
 h.slots=[];h.cursor=0;vi.clearAllMocks();vi.stubGlobal('fetch',h.fetch);
 vi.stubGlobal('window',Object.assign(new EventTarget(),{Razorpay:class{constructor(o:Options){options=o;}open(){}on(){}}}));
 h.fetch.mockResolvedValueOnce(response({keyId:'rzp_test_fixture',subscriptionId:'sub_fixture',amountPaise:299900,siteCount:1}));
});
afterEach(()=>vi.unstubAllGlobals());
it('identifies the checkout target when a different site is selected in the header',async()=>{
 await renderCheckout('pending-site','QA Checkout 4857d2a 13 Nov').openCheckout(null);
 expect(JSON.parse(h.fetch.mock.calls[0][1].body)).toMatchObject({projectId:'pending-site'});
 expect(options.description).toContain('QA Checkout 4857d2a 13 Nov');
  expect(options.description).toContain('₹2,999 per site/month');
  expect(options.description).not.toMatch(/\bGST\b/i);
 expect(options.description).toContain('Test Mode');
});
it('keeps verification state in the modal owner through child unmount/restoration and prevents a second checkout',async()=>{
 await renderCheckout().openCheckout(()=>h.restore);
 // The content/button is now unmounted by the Radix handoff, but its owner stays.
 h.fetch.mockResolvedValueOnce(response({verified:true,initialChargeCaptured:true}));returned();
 await vi.waitFor(()=>expect(renderCheckout().result).toContain('Your payment went through. This page will update when your site is ready.'));
 expect(h.restore).toHaveBeenCalledTimes(1);expect(renderCheckout().busy).toBe(false);expect(h.busy).toHaveBeenLastCalledWith(false);
 await renderCheckout().openCheckout(null);expect(h.fetch).toHaveBeenCalledTimes(2);
});
it.each([202,200])('retains pending/authorization-only responses without claiming paid access (%s)',async status=>{
 await renderCheckout().openCheckout(()=>h.restore);h.fetch.mockResolvedValueOnce(response({verified:true,initialChargeCaptured:false},status));returned();
 await vi.waitFor(()=>expect(renderCheckout().result).toContain(status === 202 ? "Your payment is still processing" : "Payment setup is complete. Check here when the first monthly payment is confirmed."));
 expect(renderCheckout().result).not.toContain('site is unlocked');expect(h.restore).toHaveBeenCalledTimes(1);
 await renderCheckout().openCheckout(null);expect(h.fetch).toHaveBeenCalledTimes(2);
});
it('restores cancellation without a paid result and keeps retry available for the same site',async()=>{
 await renderCheckout().openCheckout(()=>h.restore);options.modal.ondismiss();
 expect(renderCheckout().busy).toBe(false);expect(renderCheckout().result).toBe('');expect(h.restore).toHaveBeenCalledTimes(1);
 h.fetch.mockResolvedValueOnce(response({keyId:'rzp_test_fixture',subscriptionId:'sub_fixture',amountPaise:299900,siteCount:1}));
 await renderCheckout().openCheckout(()=>h.restore);expect(h.fetch).toHaveBeenCalledTimes(2);
});
it('reports failed verification and never reports paid access',async()=>{
 await renderCheckout().openCheckout(()=>h.restore);h.fetch.mockResolvedValueOnce(response({error:'Verification unavailable'},503));returned();
 await vi.waitFor(()=>expect(renderCheckout().error).toBe('Verification unavailable'));expect(renderCheckout().result).toBe('');expect(h.restore).toHaveBeenCalledTimes(1);
});
it('does not let dismissal interrupt verification and resets state only for a subsequent site',async()=>{
 await renderCheckout().openCheckout(()=>h.restore);h.fetch.mockResolvedValueOnce(response({verified:true,initialChargeCaptured:true}));returned();options.modal.ondismiss();
 await vi.waitFor(()=>expect(h.restore).toHaveBeenCalledTimes(1));
 expect(renderCheckout().result).not.toBe('');renderCheckout().reset();expect(renderCheckout().result).toBe('');
});
