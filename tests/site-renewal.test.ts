import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { renewalMessage, renewalState, prepaidCoverageMessage, expireCachedSiteAccess, type SiteRenewalState } from "../src/lib/site-renewal";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), site: vi.fn(), preview: vi.fn(), reopen: vi.fn(), hold: vi.fn(), settle: vi.fn(), role: "Super Admin" }));
vi.mock("@/lib/site-subscription-hold-server", () => ({ beginSiteHold: mocks.hold, settleSiteHold: mocks.settle }));
vi.mock("@/lib/razorpay/test-auth", () => ({ authenticatedCompanyAdmin: mocks.auth }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc: mocks.reopen }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../src/components/store", () => ({ useStore: () => ({ role: mocks.role }) }));
import { POST } from "../src/app/api/sites/[projectId]/renew/route";
import { RenewSiteButton } from "../src/components/renew-site";
import { EditSiteButton } from "../src/components/edit-site";
import { SiteReadOnlyContext } from "../src/components/site-read-only";

const site = "91499a0b-1f64-4483-9155-4947930bc13a";
const company = "267656d7-80f8-4793-9c8b-61d2f5b26056";
const state: SiteRenewalState = { projectId: site, completed: true, reopened: false, hasCompletion: true,
  periodEnd: "2026-10-29T18:30:00Z", requiresPayment: true, canTrack: false, renewalNeeded: false };
it("shows prepaid dates separately and never uses them to extend current access", () => {
  const value={...state,completed:false,canTrack:true,periodEnd:"2026-11-16T18:30:00Z",nextPeriodStart:"2026-11-16T18:30:00Z",nextPeriodEnd:"2026-12-16T18:30:00Z"};
  expect(prepaidCoverageMessage(value)).toContain("17 Nov 2026, 12:00 am IST to 17 Dec 2026, 12:00 am IST");
  expect(renewalState(value,site).periodEnd).toBe(value.periodEnd);
  expect(expireCachedSiteAccess(value,Date.parse(value.periodEnd)).canTrack).toBe(false);
  expect(()=>renewalState({...value,nextPeriodEnd:value.nextPeriodStart},site)).toThrow();
  expect(prepaidCoverageMessage(state)).toBeNull();
});
const request = (body: object, origin = "https://constat-staging-app.vercel.app") => POST(new NextRequest(`https://constat-staging-app.vercel.app/api/sites/${site}/renew`, {
  method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
}), { params: Promise.resolve({ projectId: site }) });
beforeEach(() => {
  vi.clearAllMocks(); mocks.role = "Super Admin";
  const query = { select: () => query, eq: () => query, maybeSingle: mocks.site };
  mocks.auth.mockResolvedValue({ user: { id: "owner" }, supabase: { from: () => query, rpc: mocks.preview } });
  mocks.site.mockResolvedValue({ data: { id: site }, error: null });
  mocks.preview.mockResolvedValue({ data: state, error: null });
  mocks.reopen.mockResolvedValue({ data: { ...state, completed: false, reopened: true, canTrack: true }, error: null });
});
it("previews the exact current paid expiry without changing the site", async () => {
  const response = await request({ organizationId: company, confirm: false });
  expect(response.status).toBe(200); expect(await response.json()).toEqual(state);
  expect(mocks.reopen).not.toHaveBeenCalled();
});
it("describes restored paid access without inventing a cancellation or advancing future coverage", () => {
  const message = renewalMessage({ ...state, completed: false, hasCompletion: false, canTrack: true,
    nextPeriodStart: "2026-10-29T18:30:00Z", accessReason: null });
  expect(message).toContain("Tracking is available until 30 Oct 2026, 12:00 am IST");
  expect(message).not.toMatch(/cancel|refund|locked|next verified paid period/);
});
it("reopens the same site through the atomic RPC using the authenticated owner", async () => {
  const response = await request({ organizationId: company, confirm: true });
  expect(response.status).toBe(200);
  expect(mocks.reopen).toHaveBeenCalledWith("reopen_completed_site", { target_project: site, actor: "owner" });
  expect(await response.json()).toMatchObject({ projectId: site, periodEnd: state.periodEnd, canTrack: true });
});
it("does not infer paid access when reopening after expiry", async () => {
  mocks.reopen.mockResolvedValue({ data: { ...state, completed: false, reopened: true, canTrack: false, periodEnd: null, renewalNeeded: true }, error: null });
  const result = await (await request({ organizationId: company, confirm: true })).json();
  expect(result.canTrack).toBe(false); expect(result.periodEnd).toBeNull();
  expect(renewalMessage(result)).toContain("Updating a payment method alone does not grant access");
});
it("passes duplicate confirmations to the same idempotent operation", async () => {
  await request({ organizationId: company, confirm: true });
  mocks.preview.mockResolvedValue({ data: { ...state, completed: false, reopened: true }, error: null });
  await request({ organizationId: company, confirm: true });
  expect(mocks.reopen.mock.calls[0]).toEqual(mocks.reopen.mock.calls[1]);
});
it("requires owner billing permission", async () => {
  mocks.auth.mockResolvedValue(null);
  expect((await request({ organizationId: company, confirm: true })).status).toBe(403);
  expect(mocks.reopen).not.toHaveBeenCalled();
});
it("blocks another company's site and cross-origin requests", async () => {
  expect((await request({ organizationId: company, confirm: true }, "https://other.example")).status).toBe(403);
  mocks.site.mockResolvedValue({ data: null, error: null });
  expect((await request({ organizationId: company, confirm: true })).status).toBe(403);
  expect(mocks.reopen).not.toHaveBeenCalled();
});
it("rejects caller-supplied access dates, actor or payment evidence", async () => {
  for (const extra of [{ actor: "other" }, { periodEnd: "2099-01-01" }, { paid: true }]) {
    expect((await request({ organizationId: company, confirm: true, ...extra })).status).toBe(400);
  }
  expect(mocks.reopen).not.toHaveBeenCalled();
});
it("does not reopen a site without confirmed completion", async () => {
  mocks.preview.mockResolvedValue({ data: { ...state, hasCompletion: false }, error: null });
  expect((await request({ organizationId: company, confirm: true })).status).toBe(409);
  expect(mocks.reopen).not.toHaveBeenCalled();
});
it("keeps lookup and uncertain-write failures visible for safe retry", async () => {
  mocks.preview.mockResolvedValueOnce({ data: null, error: { message: "lookup" } });
  expect((await request({ organizationId: company, confirm: true })).status).toBe(503);
  expect(mocks.reopen).not.toHaveBeenCalled();
  mocks.reopen.mockResolvedValueOnce({ data: null, error: { message: "timeout" } });
  expect((await request({ organizationId: company, confirm: true })).status).toBe(503);
  expect((await request({ organizationId: company, confirm: true })).status).toBe(200);
});
it("rejects mismatched or malformed server state", () => {
  expect(() => renewalState({ ...state, projectId: "other" }, site)).toThrow();
  expect(() => renewalState({ ...state, periodEnd: "invalid" }, site)).toThrow();
  expect(() => renewalState({ ...state, canTrack: "yes" }, site)).toThrow();
});
it("shows Renew site only to the owner", () => {
  const props = { project: { id: site, name: "Fixture", organization_id: company } };
  expect(renderToStaticMarkup(createElement(RenewSiteButton, props))).toContain("Renew site");
  mocks.role = "Employee";
  expect(renderToStaticMarkup(createElement(RenewSiteButton, props))).toBe("");
});
it("disables site editing while keeping renewal available in a read-only row", () => {
  const project = { id: site, name: "Fixture", organization_id: company, location: "Test", description: "", status: "active" as const };
  const edit = createElement(EditSiteButton, { project });
  expect(renderToStaticMarkup(createElement(SiteReadOnlyContext.Provider, { value: true }, edit))).toContain("disabled");
  expect(renderToStaticMarkup(createElement(SiteReadOnlyContext.Provider, { value: false }, edit))).not.toContain("disabled");
  expect(renderToStaticMarkup(createElement(SiteReadOnlyContext.Provider, { value: true }, createElement(RenewSiteButton, { project })))).not.toContain("disabled");
});

it("confirms provider resumption before reopening a held site", async () => {
  mocks.preview.mockResolvedValue({data:{...state,billingHold:"paused"},error:null});
  mocks.hold.mockResolvedValue({project_id:site,phase:"resuming"});
  mocks.settle.mockResolvedValue({phase:"active"});
  expect((await request({organizationId:company,confirm:true})).status).toBe(200);
  expect(mocks.hold).toHaveBeenCalledWith(site,"owner","reopen");
  expect(mocks.settle.mock.invocationCallOrder[0]).toBeLessThan(mocks.reopen.mock.invocationCallOrder[0]);
});
it("provider failure never reports restored access", async () => {
  mocks.preview.mockResolvedValue({data:{...state,billingHold:"paused"},error:null});
  mocks.hold.mockResolvedValue({project_id:site,phase:"resuming"});
  mocks.settle.mockRejectedValue(new Error("Provider confirmation is pending"));
  expect((await request({organizationId:company,confirm:true})).status).toBe(503);
  expect(mocks.reopen).not.toHaveBeenCalled();
});
