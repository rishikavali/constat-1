import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/lib/supabase/database.types";
import { metricGroups, readTracking, type SiteContext } from "../mobile/server/workspace";
import { referenceRegister, references } from "../mobile/server/references";
import { recordingScope } from "../mobile/server/recording-data";

const projectId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const companyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function context(viewIds: string[] | null, editIds: string[] | null = []): SiteContext {
  return { companyId, site: { id: projectId, name: "Test site", role: "Employee", readOnly: false, earliestDay: null },
    project: { id: projectId, companyId, name: "Test site", siteName: "Test site", location: "QA", description: "",
      status: "Active", startDate: "", nextAccountNumber: 1, createdAt: "", updatedAt: "" },
    viewIds, editIds, viewWorkValues: false, trackingWorkspace: null };
}
function database() {
  const reads: URL[] = [];
  const client = createClient<Database>("https://example.test", "test-key", {
    auth: { persistSession: false }, global: { fetch: async input => {
      const url = new URL(String(input));
      reads.push(url);
      const rows = url.pathname.endsWith("/store_items") ? [{ id: "pump", name: "Water pump", status: "active" }] : [];
      return new Response(JSON.stringify(rows), { headers: { "Content-Type": "application/json", "Content-Range": `0-${Math.max(0, rows.length - 1)}/${rows.length}` } });
    } },
  });
  return { client, reads };
}

describe("mobile Stores grants", () => {
  it("lets an inventory-only user open Stores inventory and its linked dropdown", async () => {
    const { client, reads } = database();
    const access = context(["store-items"]);
    const metrics = (await metricGroups(client, access)).flatMap(group => group.metrics);
    expect(metrics.map(metric => [metric.id, metric.screen])).toEqual([["stores", "reference"]]);
    const register = await referenceRegister(client, access, "stores");
    expect(register.sections[0].records[0].title).toBe("Water pump");
    await expect(references(client, access, "stores")).resolves.toEqual([
      { id: "pump", label: "Water pump", active: true },
    ]);
    expect(reads).toHaveLength(2);
    for (const url of reads) {
      expect(url.searchParams.get("organization_id")).toBe("eq." + companyId);
      expect(url.searchParams.get("project_id")).toBe("eq." + projectId);
    }
    await expect(recordingScope(client, access, "stores")).rejects.toMatchObject({ status: 403 });
  });

  it("keeps usage editable without granting inventory", async () => {
    const { client, reads } = database();
    const access = context(["stores"], ["stores"]);
    const metrics = (await metricGroups(client, access)).flatMap(group => group.metrics);
    expect(metrics.map(metric => [metric.id, metric.screen])).toEqual([["stores", "records"]]);
    await expect(recordingScope(client, access, "stores")).resolves.toMatchObject({ metric: "stores" });
    for (const metric of ["stores", "store-items"]) {
      await expect(referenceRegister(client, access, metric)).rejects.toMatchObject({ status: 403 });
      await expect(references(client, access, metric)).rejects.toMatchObject({ status: 403 });
    }
    expect(reads).toHaveLength(0);
  });

  it("denies inventory as soon as the inventory grant is revoked", async () => {
    const { client, reads } = database();
    const access = context(["store-items", "stores"]);
    await expect(references(client, access, "store-items")).resolves.toHaveLength(1);
    access.viewIds = ["stores"];
    expect((await readTracking(client, access)).items.map(item => item.id)).toContain("stores");
    await expect(references(client, access, "stores")).rejects.toMatchObject({ status: 403 });
    expect(reads).toHaveLength(1);
  });
});
