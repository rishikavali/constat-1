import { describe, expect, it } from "vitest";
import { labourFromRow } from "@/lib/supabase/operations";
import { workLogFromRow } from "@/lib/supabase/daily-work";
import { labourSchema } from "@/lib/models";
import { workLogSchema } from "@/lib/operations-models";

const common = {
  id: "test-entry", organization_id: "test-company", project_id: "test-site",
  record_date: "2026-10-14", created_at: "2026-10-17T06:28:41.748864+00:00",
  updated_at: "2026-10-17T06:28:41.748864+00:00", created_by: null, updated_by: null,
};

describe("hosted entry metadata survives form validation", () => {
  it.each(["2026-10-17T06:28:41.748864+00:00", "2026-10-17T11:58:41.748864+05:30", null])(
    "normalizes provider timestamp %s without fabricating missing evidence", entry_created_at => {
      const expected = entry_created_at === null ? null : "2026-10-17T06:28:41.748Z";
      const labour = labourFromRow({ ...common, entry_created_at, labour_count: 0, labour_zones: null, notes: "Disposable" });
      expect(labour.entryCreatedAt).toBe(expected);
      expect(labourSchema.safeParse({ ...labour, count: 1, notes: "Edited" }).success).toBe(true);
      const work = workLogFromRow({ ...common, entry_created_at, activity_id: "activity", location: null,
        quantity: null, unit: null, description: "Disposable", status: "started", notes: null });
      expect(work.entryCreatedAt).toBe(expected);
      expect(workLogSchema.safeParse({ ...work, notes: "Edited" }).success).toBe(true);
    },
  );
});
