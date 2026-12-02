import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/lib/supabase/database.types";
import { saveTrackingAccess } from "@/lib/supabase/tracking-access";

const scope = { assignmentId: "assignment", companyId: "company", projectId: "site", profileId: "employee" };
const opened = { viewIds: ["attendance", "steel"], editIds: ["attendance"], viewWorkValues: false };
const next = { viewIds: ["steel", "attendance"], editIds: [], viewWorkValues: true };
function database(rows: unknown[]) {
  const requests: { url: URL; body: unknown }[] = [];
  const client = createClient<Database>("https://example.test", "test-key", {
    auth: { persistSession: false }, global: { fetch: async (input, init) => {
      requests.push({ url: new URL(String(input)), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(rows), { headers: { "Content-Type": "application/json" } });
    } },
  });
  return { client, requests };
}
describe("saving tracking grants", () => {
  it("matches the loaded grants and assignment atomically and uses the database's saved result", async () => {
    const { client, requests } = database([{ tracking_metric_ids: [], tracking_view_metric_ids: ["attendance", "steel"], view_work_values: true }]);
    expect(await saveTrackingAccess(client, scope, opened, next)).toEqual({ ...next, viewIds: ["attendance", "steel"] });
    const query = requests[0].url.searchParams;
    for (const [field, value] of Object.entries({ id: "assignment", organization_id: "company", project_id: "site", profile_id: "employee", status: "active", view_work_values: "false" })) {
      expect(query.get(field)).toBe("eq." + value);
    }
    expect(query.getAll("tracking_metric_ids")).toEqual(["cs.{attendance}", "cd.{attendance}"]);
    expect(query.getAll("tracking_view_metric_ids")).toEqual(["cs.{attendance,steel}", "cd.{attendance,steel}"]);
    expect(requests[0].body).toEqual({ tracking_metric_ids: [], tracking_view_metric_ids: next.viewIds, view_work_values: true });
  });
  it("does not report success or retry with broader filters when the assignment or grants changed", async () => {
    const { client, requests } = database([]);
    await expect(saveTrackingAccess(client, scope, opened, next)).rejects.toThrow(/Reopen Tracking access/);
    expect(requests).toHaveLength(1);
  });
});
