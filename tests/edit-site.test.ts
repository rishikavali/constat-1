import { describe, expect, it, vi } from "vitest";
import { siteDetailsSchema, siteUpdatePayload, pendingSitePayload, projectEntryPayload } from "@/lib/project-entry";
import { updateSiteDetails } from "@/lib/supabase/projects";

const details = { name: " New name ", location: " New location ", description: " Description " };
describe("site detail edits", () => {
  it("validates the three fields and excludes all identity, date and subscription inputs", () => {
    expect(siteUpdatePayload({ ...details, startDate: "2030-01-01", siteName: "changed", requires_payment: false } as typeof details)).toEqual({ name: "New name", location: "New location", description: "Description" });
    expect(siteDetailsSchema.safeParse({ ...details, name: " " }).success).toBe(false);
    expect(siteDetailsSchema.safeParse({ ...details, location: " " }).success).toBe(false);
    expect(siteDetailsSchema.safeParse({ ...details, description: "x".repeat(2001) }).success).toBe(false);
    expect(siteUpdatePayload({ ...details, description: "" }).description).toBeNull();
    expect(pendingSitePayload(details, "company", "new-id")).not.toHaveProperty("starts");
    expect(projectEntryPayload({ ...details, startDate: "2030-01-01" }).startDate).toBe("2030-01-01");
  });
  it("targets the row's site/company, requires a returned row and surfaces denial", async () => {
    const query = { update: vi.fn(), eq: vi.fn(), neq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn() };
    for (const key of ["update", "eq", "neq", "select"] as const) query[key].mockReturnValue(query);
    const client = { from: vi.fn(() => query) } as unknown as Parameters<typeof updateSiteDetails>[0];
    query.maybeSingle.mockResolvedValue({ data: { id: "row-site" }, error: null });
    await updateSiteDetails(client, { id: "row-site", organization_id: "row-company" }, details);
    expect(query.eq.mock.calls).toEqual([["id", "row-site"], ["organization_id", "row-company"]]);
    expect(query.neq).toHaveBeenCalledWith("status", "completed");
    expect(query.update).toHaveBeenCalledWith(siteUpdatePayload(details));
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(updateSiteDetails(client, { id: "row-site", organization_id: "row-company" }, details)).rejects.toThrow("writable access");
    query.maybeSingle.mockResolvedValue({ data: null, error: { message: "Permission revoked" } });
    await expect(updateSiteDetails(client, { id: "row-site", organization_id: "row-company" }, details)).rejects.toThrow("Permission revoked");
  });
});
