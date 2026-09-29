import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
import { fetchLivePlan, createLiveSubscription, cancelLiveSubscription } from "@/lib/razorpay/live-client";
import { subscriptionNotes, subscriptionMatches } from "@/lib/razorpay/charge-evidence";
import { sealLiveIntent, readLiveIntent } from "@/lib/razorpay/live-intent";
import { sealTestIntent } from "@/lib/razorpay/test-intent";
import { POST as start } from "@/app/api/razorpay/live-subscription/route";
import { POST as hook } from "@/app/api/razorpay/live-webhook/route";
import { GET as cron } from "@/app/api/razorpay/live-reconcile/route";
import { NextRequest } from "next/server";
import * as f from "./fixtures/razorpay";
const fetchMock=vi.fn();
function enableFakeProduction() {
  for(const [k,v] of Object.entries({ RAZORPAY_LIVE_ENABLED:"true",CONSTAT_DEPLOYMENT_ENV:"production",
    CONSTAT_LIVE_SUPABASE_PROJECT_REF:"abcdefghijklmnopqrst", NEXT_PUBLIC_SUPABASE_URL:"https://abcdefghijklmnopqrst.supabase.co",
    RAZORPAY_LIVE_KEY_ID:"rzp_live_fixture",RAZORPAY_LIVE_KEY_SECRET:"synthetic-live-secret-only",
    RAZORPAY_TEST_CHECKOUT_ENABLED:"false",RAZORPAY_TEST_WEBHOOK_ENABLED:"false",RAZORPAY_TEST_ENTITLEMENTS_ENABLED:"false",RAZORPAY_TEST_RECONCILE_ENABLED:"false" }))vi.stubEnv(k,v);
}
beforeEach(()=>{vi.stubGlobal("fetch",fetchMock);fetchMock.mockReset();});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("separate Live boundary (network mocked; no Live credentials)",()=>{
  it("defaults off with no provider request",async()=>{vi.stubEnv("RAZORPAY_LIVE_ENABLED","false");await expect(fetchLivePlan("plan_Fixture")).rejects.toThrow();expect(fetchMock).not.toHaveBeenCalled();});
  it.each([
    { RAZORPAY_LIVE_KEY_ID:"rzp_test_fixture" }, { CONSTAT_DEPLOYMENT_ENV:"staging" },
    { NEXT_PUBLIC_SUPABASE_URL:"https://ckyhjqyswmswewmkwcnb.supabase.co", CONSTAT_LIVE_SUPABASE_PROJECT_REF:"ckyhjqyswmswewmkwcnb" },
    { NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321" },{ RAZORPAY_TEST_CHECKOUT_ENABLED:"true" },
    { RAZORPAY_TEST_KEY_SECRET:"synthetic-live-secret-only" },
  ])("rejects mode/target confusion before any fetch: %j",async patch=>{enableFakeProduction();for(const[k,v]of Object.entries(patch))vi.stubEnv(k,v);await expect(fetchLivePlan("plan_Fixture")).rejects.toThrow();expect(fetchMock).not.toHaveBeenCalled();});
  it("uses the isolated credential and no-store transport for creation and cycle-end cancellation",async()=>{
    enableFakeProduction();fetchMock.mockImplementation(()=>Promise.resolve(Response.json({id:"sub_Fixture"})));
    await createLiveSubscription({plan_id:"plan_Fixture",quantity:1,total_count:120});await cancelLiveSubscription("sub_Fixture");
    expect(fetchMock).toHaveBeenCalledTimes(2);expect(fetchMock.mock.calls[0][1].cache).toBe("no-store");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({quantity:1,total_count:120,customer_notify:false});
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({cancel_at_cycle_end:true});
  });
  it("never returns provider bodies or credentials in errors",async()=>{enableFakeProduction();fetchMock.mockResolvedValue(new Response("private-data",{status:401}));await expect(fetchLivePlan("plan_Fixture")).rejects.toThrow("Live Mode request failed (401)");});
  it("rejects Test notes and cookies even when IDs or signing test fixture secrets match",()=>{
    const live={...f.link,provider_mode:"live" as const};expect(subscriptionMatches(live,f.subscription,f.plan)).toBe(false);
    expect(subscriptionMatches(live,{...f.subscription,notes:subscriptionNotes(live)},f.plan)).toBe(true);
    const intent={subscriptionId:f.subscription.id,organizationId:f.link.organization_id,userId:f.link.created_by,planId:f.plan.id,projectIds:f.link.project_ids,siteCount:1,amountPaise:299900,expiresAt:Date.now()+10000};
    expect(readLiveIntent(sealTestIntent(intent,"synthetic-same-secret"),"synthetic-same-secret")).toBeNull();
    expect(readLiveIntent(sealLiveIntent(intent,"synthetic-same-secret"),"synthetic-same-secret")).toMatchObject(intent);
  });
  it("keeps all Live ingress disabled absent its explicit flags",async()=>{
    vi.stubEnv("RAZORPAY_LIVE_CHECKOUT_ENABLED","false");vi.stubEnv("RAZORPAY_LIVE_WEBHOOK_ENABLED","false");vi.stubEnv("RAZORPAY_LIVE_RECONCILE_ENABLED","false");
    const r=new NextRequest("https://example.test/api/razorpay/live-subscription",{method:"POST",body:"{}"});
    expect((await start(r)).status).toBe(404);expect((await hook(new Request(r))).status).toBe(404);
    expect((await cron(new NextRequest("https://example.test/api/razorpay/live-reconcile"))).status).toBe(404);expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rejects a forged raw-body Live webhook without any provider or database request",async()=>{
    enableFakeProduction();vi.stubEnv("RAZORPAY_LIVE_WEBHOOK_ENABLED","true");
    vi.stubEnv("RAZORPAY_LIVE_WEBHOOK_SECRET","synthetic-independent-webhook-secret-32");
    const response=await hook(new Request("https://example.test/api/razorpay/live-webhook",{method:"POST",body:'{"event":"subscription.charged"}',headers:{"x-razorpay-signature":"0".repeat(64)}}));
    expect(response.status).toBe(400);expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rejects scheduler credential reuse before any transport",async()=>{
    vi.stubEnv("RAZORPAY_LIVE_RECONCILE_ENABLED","true");vi.stubEnv("RAZORPAY_LIVE_RECONCILE_SECRET","synthetic-reused-credential-more-than-32");
    vi.stubEnv("RAZORPAY_TEST_RECONCILE_SECRET","synthetic-reused-credential-more-than-32");
    expect((await cron(new NextRequest("https://example.test/api/razorpay/live-reconcile"))).status).toBe(404);expect(fetchMock).not.toHaveBeenCalled();
  });
});
