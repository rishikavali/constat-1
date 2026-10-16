import { describe, expect, it } from "vitest";
import {
  dailyWorkErrorMessage,
  workActivityFromRow,
  workActivityToInsert,
  workActivityToUpdate,
  workLogFromRow,
  workLogToInsert,
  workLogToUpdate,
} from "@/lib/supabase/daily-work";

const activity = {
  id: "10000000-0000-0000-0000-000000000001",
  projectId: "20000000-0000-0000-0000-000000000001",
  name: " Earthwork ",
  defaultUnit: " m³ ",
  status: "Active" as const,
  createdAt: "2026-09-24T00:00:00.000Z",
  updatedAt: "2026-09-24T00:00:00.000Z",
};

const log = {
  id: "30000000-0000-0000-0000-000000000001",
  projectId: activity.projectId,
  activityId: activity.id,
  date: "2026-09-24",
  location: " Pier A ",
  quantity: 12.5,
  unit: " m³ ",
  description: " Excavation completed ",
  status: "Completed" as const,
  notes: " Checked ",
  createdAt: "2026-09-24T00:00:00.000Z",
  updatedAt: "2026-09-24T00:00:00.000Z",
};

describe("Supabase Daily Work mapping", () => {
  it("maps activity records without changing project ownership", () => {
    const insert = workActivityToInsert(
      activity,
      "40000000-0000-0000-0000-000000000001",
    );
    expect(insert).toMatchObject({
      id: activity.id,
      organization_id: "40000000-0000-0000-0000-000000000001",
      project_id: activity.projectId,
      name: "Earthwork",
      default_unit: "m³",
      status: "active",
    });
    expect(workActivityToUpdate({ ...activity, status: "Inactive" })).toEqual({
      name: "Earthwork",
      default_unit: "m³",
      status: "inactive",
    });
    expect(
      workActivityFromRow({
        id: activity.id,
        organization_id: insert.organization_id,
        project_id: activity.projectId,
        name: "Earthwork",
        default_unit: "m³",
        status: "active",
        created_at: activity.createdAt,
        updated_at: activity.updatedAt,
        created_by: null,
        updated_by: null,
      }),
    ).toEqual({ ...activity, name: "Earthwork", defaultUnit: "m³" });
  });

  it("maps logs, enum values and nullable fields", () => {
    const insert = workLogToInsert(
      log,
      "40000000-0000-0000-0000-000000000001",
    );
    expect(insert).toMatchObject({
      organization_id: "40000000-0000-0000-0000-000000000001",
      project_id: activity.projectId,
      activity_id: activity.id,
      record_date: "2026-09-24",
      location: "Pier A",
      quantity: 12.5,
      unit: "m³",
      description: "Excavation completed",
      status: "completed",
      notes: "Checked",
    });
    expect(workLogToUpdate({ ...log, quantity: null, unit: "", notes: "" }))
      .toMatchObject({ quantity: null, unit: null, notes: null });
    expect(
      workLogFromRow({
        id: log.id,
        organization_id: insert.organization_id,
        project_id: log.projectId,
        activity_id: log.activityId,
        record_date: log.date,
        location: null,
        quantity: null,
        unit: null,
        description: "Started excavation",
        status: "started",
        notes: null,
        entry_created_at: null,
        created_at: log.createdAt,
        updated_at: log.updatedAt,
        created_by: null,
        updated_by: null,
      }),
    ).toMatchObject({
      location: "",
      quantity: null,
      unit: "",
      description: "Started excavation",
      status: "Started",
      notes: "",
    });
  });

  it("translates expected database failures into actionable messages", () => {
    expect(dailyWorkErrorMessage({ code: "23505" })).toContain("already exists");
    expect(dailyWorkErrorMessage({ code: "23503" })).toContain("inactive");
    expect(dailyWorkErrorMessage({ code: "42501" })).toContain("permission");
    expect(dailyWorkErrorMessage({ code: "23514" })).toContain("invalid");
  });
});
