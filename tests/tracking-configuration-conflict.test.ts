import { describe, expect, it, vi } from "vitest";
import { saveCloudRecord, trackingWorkspaceFromRow } from "../src/lib/supabase/operations";
import type { createClient } from "../src/lib/supabase/client";

const stamp = "2026-10-17T15:20:00.123456+00:00";
const row = { id: "site", project_id: "site", organization_id: "company", defaults_version: 2,
  hidden_items: [], custom_items: [], tracking_groups: [], hidden_groups: [], deleted_items: [], deleted_groups: [],
  default_group_overrides: [], default_metric_overrides: [], default_metric_versions: [],
  created_at: stamp, updated_at: stamp, created_by: null, updated_by: null };

describe("tracking configuration concurrency", () => {
  function client(data: unknown, error: unknown = null) {
    const query = { update: vi.fn(), insert: vi.fn(), eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn() };
    for (const method of ["update", "insert", "eq", "select"] as const) query[method].mockReturnValue(query);
    query.maybeSingle.mockResolvedValue({ data, error });
    return { query, db: { from: vi.fn(() => query) } as unknown as ReturnType<typeof createClient> };
  }
  it("preserves database microseconds rather than a client-generated save timestamp", async () => {
    const settings = trackingWorkspaceFromRow(row);
    expect(settings.serverUpdatedAt).toBe(stamp);
    const { db, query } = client(row);
    await saveCloudRecord(db, "trackingWorkspaces", { ...settings, updatedAt: "2099-01-01T00:00:00.000Z" }, "company", [], true);
    expect(query.eq).toHaveBeenCalledWith("updated_at", stamp);
    expect(query.insert).not.toHaveBeenCalled();
  });
  it("rejects a stale tab without reporting success or replacing the current settings", async () => {
    const { db } = client(null);
    await expect(saveCloudRecord(db, "trackingWorkspaces", trackingWorkspaceFromRow(row), "company", [], true)).rejects.toThrow("changed in another session");
  });
  it("rejects racing first saves instead of an overwriting upsert", async () => {
    const { db, query } = client(null, { code: "23505", message: "duplicate" });
    const settings = { ...trackingWorkspaceFromRow(row), serverUpdatedAt: undefined };
    await expect(saveCloudRecord(db, "trackingWorkspaces", settings, "company", [], false)).rejects.toThrow("changed in another session");
    expect(query.insert).toHaveBeenCalledOnce();
    expect(query.update).not.toHaveBeenCalled();
  });
});
