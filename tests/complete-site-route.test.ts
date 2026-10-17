import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const m = vi.hoisted(() => ({ auth: vi.fn(), complete: vi.fn(), site: vi.fn() }));
vi.mock("@/lib/razorpay/test-auth", () => ({ authenticatedCompanyAdmin: m.auth }));
vi.mock("@/lib/site-completion-server", () => ({ completeSite: m.complete }));
import { POST } from "../src/app/api/sites/[projectId]/complete/route";
const site = "91499a0b-1f64-4483-9155-4947930bc13a", company = "267656d7-80f8-4793-9c8b-61d2f5b26056";
const request = (body: object, origin="https://constat-staging-app.vercel.app") => POST(new NextRequest(`https://constat-staging-app.vercel.app/api/sites/${site}/complete`, {
  method:"POST", headers: { origin, "Content-Type":"application/json" }, body:JSON.stringify(body),
}), { params:Promise.resolve({projectId:site}) });
beforeEach(() => {
  vi.clearAllMocks();
  const q = { select: () => q, eq: vi.fn(() => q), maybeSingle: m.site };
  m.auth.mockResolvedValue({ user:{id:"owner"}, supabase:{from:()=>q, rpc:async(name:string)=>({data:name==="billing_runtime_mode"?"test":{projectId:site,completed:false,reopened:false,hasCompletion:false,requiresPayment:true,canTrack:true,renewalNeeded:false,periodEnd:"2026-10-30T18:30:00Z"},error:null})} });
  m.site.mockResolvedValue({data:{id:site,organization_id:company,requires_payment:true},error:null});
  m.complete.mockResolvedValue({completed:true,effective:"2026-10-30T18:30:00Z"});
});
it("requires the existing company billing permissions", async()=>{
  m.auth.mockResolvedValue(null); expect((await request({organizationId:company,confirm:true})).status).toBe(403); expect(m.complete).not.toHaveBeenCalled();
});
it("rejects cross-origin completion",async()=>{
  expect((await request({organizationId:company,confirm:true},"https://untrusted.test")).status).toBe(403); expect(m.complete).not.toHaveBeenCalled();
});
it("rejects a site outside the authorized company",async()=>{
  m.site.mockResolvedValue({data:null,error:null}); expect((await request({organizationId:company,confirm:true})).status).toBe(403); expect(m.complete).not.toHaveBeenCalled();
});
it("requires an explicit confirmation flag and rejects extra fields",async()=>{
  expect((await request({organizationId:company})).status).toBe(400);
  expect((await request({organizationId:company,confirm:true,actor:"other"})).status).toBe(400);
  expect(m.complete).not.toHaveBeenCalled();
});
it("keeps preview separate from confirmation and passes the authenticated actor",async()=>{
  await request({organizationId:company,confirm:false}); expect(m.complete).toHaveBeenCalledWith(expect.objectContaining({id:site}),"owner","test",false);
});
it("reports uncertainty instead of successful completion",async()=>{
  m.complete.mockRejectedValue(new Error("Cancellation is uncertain")); const result=await request({organizationId:company,confirm:true});
  expect(result.status).toBe(503); expect(await result.json()).toEqual({error:"Cancellation is uncertain"});
});
