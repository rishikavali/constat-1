import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/lib/supabase/database.types";
import { metricGroups, readTracking, type SiteContext } from "../mobile/server/workspace";
import { referenceRegister } from "../mobile/server/references";
import { recordingScope } from "../mobile/server/recording-data";

const projectId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const companyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function context(viewIds: string[] | null, editIds: string[] | null = []): SiteContext {
  return { companyId, site: { id: projectId, name: "Test site", role: "Employee", readOnly: false, earliestDay: null },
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

describe("mobile tracking grants", () => {
  it("lists and opens Stores inventory with only the inventory view grant", async () => {
    const { client, reads } = database();
    const access = context(["store-items"]);
    const metrics = (await metricGroups(client, access)).flatMap(group => group.metrics);
    expect(metrics.map(metric => [metric.id, metric.screen])).toEqual([["store-items", "reference"]]);
    const register = await referenceRegister(client, access, "store-items");
    expect(register.sections[0].records[0].title).toBe("Water pump");
    expect(reads).toHaveLength(1);
    expect(reads[0].searchParams.get("organization_id")).toBe("eq." + companyId);
    expect(reads[0].searchParams.get("project_id")).toBe("eq." + projectId);
    await expect(recordingScope(client, access, "stores")).rejects.toMatchObject({ status: 403 });
    await expect(recordingScope(client, access, "store-items")).rejects.toMatchObject({ status: 404 });
  });

  it("does not turn store usage permission into inventory access", async () => {
    const { client, reads } = database();
    const access = context(["stores"], ["stores"]);
    expect((await metricGroups(client, access)).flatMap(group => group.metrics.map(metric => [metric.id, metric.screen])))
      .toEqual([["stores", "records"]]);
    await expect(recordingScope(client, access, "stores")).resolves.toMatchObject({ metric: "stores" });
    for (const metric of ["store-items", "stores"]) {
      await expect(referenceRegister(client, access, metric)).rejects.toMatchObject({ status: 403 });
    }
    expect(reads).toHaveLength(0);
  });

  it("keeps both store grants distinct and denies inventory after revocation", async () => {
    const { client, reads } = database();
    const access = context(["store-items", "stores"]);
    expect((await metricGroups(client, access)).flatMap(group => group.metrics.map(metric => metric.id)).sort())
      .toEqual(["store-items", "stores"]);
    await referenceRegister(client, access, "store-items");
    expect((await referenceRegister(client, access, "stores")).sections[0].records[0].title).toBe("Water pump");
    access.viewIds = [];
    expect((await readTracking(client, access)).items).toEqual([]);
    await expect(referenceRegister(client, access, "store-items")).rejects.toMatchObject({ status: 403 });
    expect(reads).toHaveLength(2);
  });
});
