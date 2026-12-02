import { kolkataDay } from "./dashboard-date-range";
import { inRange } from "./format";
import type { Database } from "./models";

export const machineTypeField = { key: "type", title: "Machine type", className: "machine-type-column" } as const;

export const machineRegisterFields = [
  { key: "name", title: "Machine", className: "machine-name-column" },
  machineTypeField,
  { key: "identification", title: "Identification", className: "numeric-column" },
  { key: "meterUnit", title: "Meter unit", className: "work-unit machine-meter-unit-column" },
  { key: "status", title: "Status", className: "machine-status-column" },
] as const;

export type MachineRegisterValues = Partial<Record<(typeof machineRegisterFields)[number]["key"], string>>;

export function machineRegisterValue(machine: MachineRegisterValues | undefined, key: keyof MachineRegisterValues) {
  const value = machine?.[key];
  return value?.trim() ? value : "—";
}

/** Display the current identity without rewriting the label saved on an entry. */
export function machineIdentity(machine: MachineRegisterValues | undefined, recordedName?: string, fleetName?: string) {
  const saved = recordedName?.trim();
  const name = machine?.name?.trim() || fleetName?.trim() || saved || "Historical machine";
  return { name, recordedName: saved && saved !== name ? saved : undefined };
}

export function machineIdentityText(machine: MachineRegisterValues | undefined, recordedName?: string, fleetName?: string) {
  const identity = machineIdentity(machine, recordedName, fleetName);
  return identity.recordedName ? `${identity.name}\nRecorded as ${identity.recordedName}` : identity.name;
}

type MachineRegisterRecord = { id: string; createdAt: string; values: MachineRegisterValues };

export function siteMachineRecords(
  db: Pick<Database, "machines" | "defaultTrackingEntries">,
  projectId: string | undefined,
  viewIds: readonly string[] | null,
) {
  const machines = new Map<string, MachineRegisterRecord>();
  if (!projectId || (viewIds !== null && !viewIds.includes("machinery"))) return machines;
  for (const row of db.machines) {
    if (row.projectId === projectId) machines.set(row.id, { id: row.id, createdAt: row.createdAt, values: row });
  }
  for (const row of db.defaultTrackingEntries) {
    if (row.projectId === projectId && row.metricId === "machinery") machines.set(row.id, row);
  }
  return machines;
}

/** The register's date filter uses the original site-local day a machine was added. */
export function machineAddedInRange(createdAt: string, from: string, to: string) {
  return inRange(kolkataDay(createdAt), from, to);
}
