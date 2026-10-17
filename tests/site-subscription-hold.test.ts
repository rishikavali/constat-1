import { describe, expect, it, vi } from "vitest";
import { holdConfirmed, settleSubscriptionHold, type SubscriptionHold } from "../src/lib/site-subscription-hold";
import type { RazorpaySubscription } from "../src/lib/razorpay/client";
import { CancellationRejected } from "../src/lib/razorpay/cancellation-error";
const start=Date.parse('2026-10-16T12:44:27Z'), end=Date.parse('2026-11-15T18:30:00Z'), now=()=>start+1000;
const hold={project_id:'site',organization_id:'org',payment_mode:'test',link_id:'link',subscription_id:'sub_test',generation:'g',phase:'pausing',operation_id:'op',dispatched:false,period_start:new Date(start).toISOString(),period_end:new Date(end).toISOString(),next_charge_at:new Date(end).toISOString(),paid_count:1,actor:'owner',last_error:null,updated_at:''} as SubscriptionHold;
const active={id:'sub_test',status:'active',current_start:start/1000,current_end:end/1000,charge_at:end/1000,paid_count:1} as RazorpaySubscription;
const paused={...active,status:'paused',charge_at:null};
function io(before:RazorpaySubscription=active,after:RazorpaySubscription=paused){ return {read:vi.fn().mockResolvedValue(before),dispatch:vi.fn().mockResolvedValue(true),mutate:vi.fn().mockResolvedValue(after),finish:vi.fn().mockImplementation(async()=>({...hold,phase:after.status==='active'?'active':'paused'})),fail:vi.fn().mockResolvedValue(undefined)}; }
describe('resumable completion',()=>{
 it('pauses and resumes a separately verified prepaid provider cycle without moving its schedule',async()=>{
   const future={...active,current_start:end/1000,current_end:end/1000+30*86400,charge_at:end/1000+30*86400,paid_count:2};
   const h={...hold,period_start:new Date(future.current_start!*1000).toISOString(),period_end:new Date(future.current_end!*1000).toISOString(),next_charge_at:new Date(future.charge_at!*1000).toISOString(),paid_count:2};
   const stopped={...future,status:'paused',charge_at:null};
   const pause=io(future,stopped);await settleSubscriptionHold(h,pause,now);
   expect(pause.mutate).toHaveBeenCalledExactlyOnceWith('pause');expect(pause.finish).toHaveBeenCalledWith(stopped);
   const resume=io(stopped,future);await settleSubscriptionHold({...h,phase:'resuming'},resume,now);
   expect(resume.mutate).toHaveBeenCalledExactlyOnceWith('resume');expect(resume.finish).toHaveBeenCalledWith(future);
 });
 it('pauses immediately without a payment or date mutation',async()=>{const ops=io(); await settleSubscriptionHold(hold,ops,now);expect(ops.mutate).toHaveBeenCalledExactlyOnceWith('pause');expect(ops.finish).toHaveBeenCalledWith(paused);});
 it('resumes the same schedule before expiry',async()=>{const ops=io(paused,active);await settleSubscriptionHold({...hold,phase:'resuming'},ops,now);expect(ops.mutate).toHaveBeenCalledExactlyOnceWith('resume');});
 it.each(['authenticated','pending','halted','cancelled'])('does not pause %s',async status=>{const ops=io({...active,status});await expect(settleSubscriptionHold(hold,ops,now)).rejects.toThrow();expect(ops.mutate).not.toHaveBeenCalled();});
 it('unknown outcomes only GET on retry',async()=>{const ops=io();ops.mutate.mockRejectedValue(new Error('timeout'));await expect(settleSubscriptionHold(hold,ops,now)).rejects.toThrow('pending');expect(ops.fail).toHaveBeenCalledWith(false);ops.mutate.mockClear();await expect(settleSubscriptionHold({...hold,dispatched:true},ops,now)).rejects.toThrow('pending');expect(ops.mutate).not.toHaveBeenCalled();});
 it('reconciles an accepted pause without another POST',async()=>{const ops=io(paused);await settleSubscriptionHold({...hold,dispatched:true},ops,now);expect(ops.dispatch).not.toHaveBeenCalled();expect(ops.mutate).not.toHaveBeenCalled();expect(ops.finish).toHaveBeenCalled();});
 it('explicit rejection releases retry',async()=>{const ops=io();ops.mutate.mockRejectedValue(new CancellationRejected());await expect(settleSubscriptionHold(hold,ops,now)).rejects.toThrow('rejected');expect(ops.fail).toHaveBeenCalledWith(true);});
 it('duplicate dispatch cannot mutate the provider',async()=>{const ops=io();ops.dispatch.mockResolvedValue(false);await expect(settleSubscriptionHold(hold,ops,now)).rejects.toThrow('progress');expect(ops.mutate).not.toHaveBeenCalled();});
 it.each([{...active,current_end:end/1000+1},{...active,charge_at:end/1000+1},{...active,paid_count:2},{...active,id:'other'}])('rejects a changed resume cycle',async s=>{const ops=io(paused,s);await expect(settleSubscriptionHold({...hold,phase:'resuming'},ops,now)).rejects.toThrow('not confirmed');expect(ops.finish).not.toHaveBeenCalled();});
 it('does not resume after expiry',async()=>{const ops=io(paused,active);await expect(settleSubscriptionHold({...hold,phase:'resuming'},ops,()=>end)).rejects.toThrow();expect(ops.mutate).not.toHaveBeenCalled();});
 it('expiry only ends a paused subscription after the exact boundary',async()=>{const ops=io(paused,{...paused,status:'cancelled'});await settleSubscriptionHold({...hold,phase:'ending'},ops,()=>end);expect(ops.mutate).toHaveBeenCalledWith('end');expect(holdConfirmed({...hold,phase:'ending'},{...paused,status:'cancelled'},end-1)).toBe(false);});
 it('expiry never cancels an active or resumed subscription',async()=>{const ops=io(active);await expect(settleSubscriptionHold({...hold,phase:'ending'},ops,()=>end)).rejects.toThrow();expect(ops.mutate).not.toHaveBeenCalled();});
 it('settled holds are idempotent',async()=>{const ops=io();await settleSubscriptionHold({...hold,phase:'active'},ops,now);expect(ops.read).not.toHaveBeenCalled();});
});

it('reconciles an uncertain resume after expiry without sending another request or cancelling it',async()=>{
 const h={...hold,phase:'resuming' as const,dispatched:true};const ops=io(active,active);
 await settleSubscriptionHold(h,ops,()=>end+1);expect(ops.finish).toHaveBeenCalledWith(active);expect(ops.mutate).not.toHaveBeenCalled();
});
it('accepts provider-confirmed terminal outcomes after expiry, but not a still-paused uncertain resume',async()=>{
 const h={...hold,phase:'resuming' as const,dispatched:true};
 for(const status of ['cancelled','completed','expired']){const ops=io({...paused,status});await settleSubscriptionHold(h,ops,()=>end+1);expect(ops.finish).toHaveBeenCalled();expect(ops.mutate).not.toHaveBeenCalled();}
 const ops=io(paused);await expect(settleSubscriptionHold(h,ops,()=>end+1)).rejects.toThrow('pending');expect(ops.fail).not.toHaveBeenCalled();expect(ops.mutate).not.toHaveBeenCalled();
});
it('resolves a confirmed later provider cycle without inventing a paid grant',async()=>{
 const later={...active,current_start:end/1000,current_end:end/1000+86400,charge_at:end/1000+86400,paid_count:2};const ops=io(later);
 await settleSubscriptionHold({...hold,phase:'resuming',dispatched:true},ops,()=>end+1);expect(ops.finish).toHaveBeenCalledWith(later);expect(ops.mutate).not.toHaveBeenCalled();
});
it('does not send a resume if expiry crosses after dispatch reservation',async()=>{
 const ops=io(paused,active);const clock=vi.fn().mockReturnValueOnce(end-1).mockReturnValue(end);
 await expect(settleSubscriptionHold({...hold,phase:'resuming'},ops,clock)).rejects.toThrow('period ended');expect(ops.mutate).not.toHaveBeenCalled();expect(ops.fail).toHaveBeenCalledWith(true);
});
