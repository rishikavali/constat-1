import { kolkataDay } from "./dashboard-date-range";
import { inRange } from "./format";

export const machineRegisterFields = [
  { key: "name", title: "Machine", className: "machine-name-column" },
  { key: "type", title: "Machine type", className: "machine-type-column" },
  { key: "identification", title: "Identification", className: "numeric-column" },
  { key: "meterUnit", title: "Meter unit", className: "work-unit machine-meter-unit-column" },
  { key: "status", title: "Status", className: "machine-status-column" },
] as const;

export type MachineRegisterValues = Partial<Record<(typeof machineRegisterFields)[number]["key"], string>>;

export function machineRegisterValue(machine: MachineRegisterValues, key: keyof MachineRegisterValues) {
  const value = machine[key];
  return value?.trim() ? value : "—";
}

/** The register's date filter uses the original site-local day a machine was added. */
export function machineAddedInRange(createdAt: string, from: string, to: string) {
  return inRange(kolkataDay(createdAt), from, to);
}
