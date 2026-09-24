import { describe, expect, it } from "vitest";
import type { Machine } from "../src/lib/models";
import {
  machineFromRow,
  machineryErrorMessage,
  machineToInsert,
  machineToUpdate,
} from "../src/lib/supabase/machinery";

const machine: Machine = {
  id: "30000000-0000-0000-0000-000000000001",
  projectId: "20000000-0000-0000-0000-000000000001",
  name: "  Excavator 01  ",
  type: "Concrete Mixer",
  identification: "  MH-01-AB-1234  ",
  status: "Maintenance",
  createdAt: "2026-09-24T08:00:00.000Z",
  updatedAt: "2026-09-24T09:00:00.000Z",
};

describe("Supabase machinery mapping", () => {
  it("maps the browser model into the existing tenant-scoped table", () => {
    expect(
      machineToInsert(machine, "10000000-0000-0000-0000-000000000001"),
    ).toEqual({
      id: machine.id,
      organization_id: "10000000-0000-0000-0000-000000000001",
      project_id: machine.projectId,
      name: "Excavator 01",
      type: "concrete_mixer",
      identification: "MH-01-AB-1234",
      status: "maintenance",
    });
  });

  it("updates only editable fields and maps empty identification to null", () => {
    expect(machineToUpdate({ ...machine, identification: "" })).toEqual({
      name: "Excavator 01",
      type: "concrete_mixer",
      identification: null,
      status: "maintenance",
    });
  });

  it("maps database values back to the established Machinery model", () => {
    expect(
      machineFromRow({
        id: machine.id,
        organization_id: "10000000-0000-0000-0000-000000000001",
        project_id: machine.projectId,
        name: "Excavator 01",
        type: "excavator",
        identification: null,
        status: "inactive",
        created_at: "2026-09-24T13:30:00+05:30",
        updated_at: "2026-09-24T14:30:00+05:30",
        created_by: null,
        updated_by: null,
      }),
    ).toEqual({
      ...machine,
      name: "Excavator 01",
      type: "Excavator",
      identification: "",
      status: "Inactive",
    });
  });

  it("turns database permission and history errors into actionable feedback", () => {
    expect(machineryErrorMessage({ code: "42501" })).toMatch(/permission/);
    expect(machineryErrorMessage({ code: "23503" })).toMatch(/inactive/);
  });
});
