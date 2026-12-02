import { describe, expect, it } from "vitest";
import type { Machine } from "../src/lib/models";
import { machineSchema } from "../src/lib/models";
import { machineTypesForSite } from "../src/lib/machine-types";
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
  type: "  Telescopic Handler  ",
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
      type: "Telescopic Handler",
      identification: "MH-01-AB-1234",
      meter_unit: null,
      status: "maintenance",
    });
  });

  it("updates an arbitrary type without changing the machine ID", () => {
    expect(machineToUpdate({ ...machine, type: "  Tunnel Boring Machine  ", identification: "" })).toEqual({
      name: "Excavator 01",
      type: "Tunnel Boring Machine",
      identification: null,
      meter_unit: null,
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
        type: "Telescopic Handler",
        identification: null,
        meter_unit: null,
        status: "inactive",
        created_at: "2026-09-24T13:30:00+05:30",
        updated_at: "2026-09-24T14:30:00+05:30",
        created_by: null,
        updated_by: null,
      }),
    ).toEqual({
      ...machine,
      name: "Excavator 01",
      type: "Telescopic Handler",
      identification: "",
      meterUnit: "",
      status: "Inactive",
    });
  });

  it("turns database permission and history errors into actionable feedback", () => {
    expect(machineryErrorMessage({ code: "42501" })).toMatch(/permission/);
    expect(machineryErrorMessage({ code: "42501", message: "This site is read-only. Renew verified paid access to resume tracking." })).toMatch(/read-only/);
    expect(machineryErrorMessage({ code: "23503" })).toMatch(/inactive/);
  });

  it("accepts trimmed free text and rejects an empty machine type", () => {
    expect(machineSchema.parse(machine).type).toBe("Telescopic Handler");
    expect(machineSchema.safeParse({ ...machine, type: "  " }).success).toBe(false);
  });

  it("derives distinct filter options only from the selected site", () => {
    const machines = [
      { projectId: "north", type: "Tunnel Boring Machine" },
      { projectId: "south", type: "Crawler Crane" },
      { projectId: "north", type: "Crawler Crane" },
      { projectId: "north", type: "Crawler Crane" },
    ];
    expect(machineTypesForSite(machines, "north")).toEqual([
      "Crawler Crane",
      "Tunnel Boring Machine",
    ]);
    expect(machineTypesForSite(machines, "south")).toEqual(["Crawler Crane"]);
  });
});
