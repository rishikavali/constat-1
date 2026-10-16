import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m=vi.hoisted(()=>({single:vi.fn(),existing:vi.fn(),link:vi.fn(),rpc:vi.fn()}));
vi.mock("@supabase/supabase-js",()=>({createClient:()=>({
  from:(table:string)=>{const q={select:()=>q,eq:()=>q,maybeSingle:table==="project_completions"?m.existing:async()=>({data:null,error:null})};return q;},rpc:m.rpc,
})}));
vi.mock("@/lib/razorpay/backend",()=>({testSiteLink:m.link,cancellationStore:vi.fn(),testSubscriptionManagement:vi.fn()}));
import { completeSite } from "../src/lib/site-completion-server";
const project={id:"site",organization_id:"company",requires_payment:false};
beforeEach(()=>{
  vi.clearAllMocks();m.existing.mockResolvedValue({data:null,error:null});m.link.mockResolvedValue(null);
  m.rpc.mockReturnValue({single:m.single});m.single.mockResolvedValue({data:{project_id:"site",renewal_stops_at:null},error:null});
});
it("requests a single confirmed completion row from the table-valued RPC",async()=>{
  expect(await completeSite(project,"owner","test",true)).toEqual({completed:true,effective:null});
  expect(m.single).toHaveBeenCalledTimes(1);expect(m.rpc).toHaveBeenCalledWith("finish_site_completion",expect.objectContaining({target_project:"site",actor:"owner"}));
});
it("does not report success if the completion receipt cannot be confirmed",async()=>{
  m.single.mockResolvedValue({data:null,error:{message:"lost response"}});
  await expect(completeSite(project,"owner","test",true)).rejects.toThrow("could not be saved");
});
it("returns the stored effective date without repeating provider cancellation",async()=>{
  m.existing.mockResolvedValue({data:{project_id:"site",renewal_stops_at:"2026-10-30T18:30:00Z"},error:null});
  expect(await completeSite(project,"owner","test",true)).toEqual({completed:true,effective:"2026-10-30T18:30:00Z"});
  expect(m.link).not.toHaveBeenCalled();expect(m.rpc).not.toHaveBeenCalled();
});
