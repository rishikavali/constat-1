import { employeeTypeOf, type Database, type TechnicalEmployee } from "./models";
import { workspaceTrackingItems } from "./tracking-workspace";
import type { VersionedTrackingEntry } from "./versioned-tracking";

export const employeeRegisters = [
  { id: "employees", type: "Technical", category: "technical", heading: "Technical employees", addLabel: "Add technical employee" },
  { id: "non-technical-employees", type: "Non-Technical", category: "non-technical", heading: "Non-technical employees", addLabel: "Add non-technical employee" },
] as const;

export type EmployeeRegister = (typeof employeeRegisters)[number];

type EmployeeValues = { name?: string; designation?: string; code?: string; status?: string };
export type EmployeeRegisterRow = { id: string; values: EmployeeValues } & (
  { kind: "original"; record: TechnicalEmployee } | { kind: "versioned"; record: VersionedTrackingEntry }
);

export function visibleEmployeeRegisters(db: Database, projectId: string, viewIds: readonly string[] | null) {
  const items = workspaceTrackingItems(db, projectId);
  return employeeRegisters.filter(register =>
    (viewIds === null || viewIds.includes(register.id)) && items.some(item => item.id === register.id));
}

export function employeeRegisterRows(db: Database, projectId: string, register: EmployeeRegister) {
  const rows = new Map<string, EmployeeRegisterRow>();
  for (const record of db.employees) {
    if (record.projectId === projectId && employeeTypeOf(record) === register.type)
      rows.set(record.id, { id: record.id, record, kind: "original", values: record });
  }
  for (const record of db.defaultTrackingEntries) {
    if (record.projectId === projectId && record.metricId === register.id)
      rows.set(record.id, { id: record.id, record, kind: "versioned", values: record.values });
  }
  return [...rows.values()].sort((a, b) =>
    b.record.createdAt.localeCompare(a.record.createdAt) || a.id.localeCompare(b.id));
}
