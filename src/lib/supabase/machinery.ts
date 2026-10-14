import type { Machine } from "@/lib/models";
import type { Database } from "./database.types";
import { trackingValuesFromRow } from "@/lib/default-tracking";

export type MachineRow = Database["public"]["Tables"]["machines"]["Row"];
export type MachineInsert =
  Database["public"]["Tables"]["machines"]["Insert"];
export type MachineUpdate =
  Database["public"]["Tables"]["machines"]["Update"];

const machineTypes = {
  excavator: "Excavator",
  concrete_mixer: "Concrete Mixer",
  tractor: "Tractor",
} as const;

const databaseMachineTypes = {
  Excavator: "excavator",
  "Concrete Mixer": "concrete_mixer",
  Tractor: "tractor",
} as const;

const machineStatuses = {
  active: "Active",
  maintenance: "Maintenance",
  inactive: "Inactive",
} as const;

const databaseMachineStatuses = {
  Active: "active",
  Maintenance: "maintenance",
  Inactive: "inactive",
} as const;

export function machineFromRow(row: MachineRow): Machine {
  return {
    id: row.id,
    ...trackingValuesFromRow(row),
    projectId: row.project_id,
    name: row.name,
    type: machineTypes[row.type],
    identification: row.identification ?? "",
    status: machineStatuses[row.status],
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function machineToInsert(
  machine: Machine,
  organizationId: string,
): MachineInsert {
  return {
    id: machine.id,
    ...(machine.trackingValues?{tracking_values:machine.trackingValues}:{}),
    organization_id: organizationId,
    project_id: machine.projectId,
    name: machine.name.trim(),
    type: databaseMachineTypes[machine.type],
    identification: machine.identification.trim() || null,
    status: databaseMachineStatuses[machine.status],
  };
}

export function machineToUpdate(machine: Machine): MachineUpdate {
  return {
    ...(machine.trackingValues?{tracking_values:machine.trackingValues}:{}),
    name: machine.name.trim(),
    type: databaseMachineTypes[machine.type],
    identification: machine.identification.trim() || null,
    status: databaseMachineStatuses[machine.status],
  };
}

export function machineryErrorMessage(error: {
  code?: string;
  message?: string;
}) {
  if (error.code === "23503")
    return "This machine has related site history. Mark it inactive instead of deleting it.";
  if (error.code === "42501" || error.code === "PGRST301")
    return "You do not have permission to manage machinery for this project.";
  if (error.code === "PGRST116")
    return "This machine is no longer available or you do not have access to it.";
  return error.message || "The machinery record could not be saved.";
}
