import type { Database } from "./models";
import type { VersionedTrackingEntry } from "./versioned-tracking";
import { projectVersionedEntries } from "./versioned-tracking";
import { machineIdentity, siteMachineRecords } from "./machine-register";
import { FieldValidationError } from "./schema-fields";
import { calculatedMeterUsage } from "../../shared/machinery-calculations";
import type { MeterPhotos } from "../../shared/machinery-meter-photos";

export { calculatedMeterUsage };

export const MACHINERY_USAGE_METRIC = "daily-machinery-usage";
export type MachineryUsageUnit = "Hours" | "Kilometres";
export type MachineryUsageStatus = "Used" | "Not used" | "Not recorded";
export type MachineryUsageMethod = "Meter readings" | "Direct entry";
export type MachineryUsageMachine = {
  id: string;
  name: string;
  meterUnit: MachineryUsageUnit | "";
  status: string;
};
export type MachineryUsageDraft = {
  machineId: string;
  machineName: string;
  status: MachineryUsageStatus;
  method: MachineryUsageMethod;
  unit: MachineryUsageUnit | "";
  configuredUnit: MachineryUsageUnit | "";
  opening: string;
  closing: string;
  quantity: string;
  remarks: string;
  meterPhotos?: MeterPhotos;
  saved?: VersionedTrackingEntry;
};

export function machineryUsageEntries(db: Database, projectId: string) {
  return db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === MACHINERY_USAGE_METRIC);
}

export function savedMachineryUsageUnit(row: VersionedTrackingEntry) {
  const unit = row.values.unit?.trim() || row.meterUnit?.trim() ||
    row.definition.parameters.find(field => field.id === "quantity")?.unit?.trim() || "";
  if (/^(h|hours)$/i.test(unit)) return "Hours";
  if (/^(km|kilometres|kilometers)$/i.test(unit)) return "Kilometres";
  return unit;
}

export function machineryUsageUnitLabel(unit: string) {
  return unit === "Hours" ? "h" : unit === "Kilometres" ? "km" : unit;
}

export function machineryUsageMeasureLabel(unit: string) {
  return unit === "h" ? "Recorded hours" : unit === "km" ? "Recorded distance" : "Recorded usage";
}

export function recordedMachineryUsage(row: VersionedTrackingEntry) {
  if (row.values.status !== "Used" || !row.values.quantity?.trim()) return null;
  const quantity = Number(row.values.quantity);
  if (!Number.isFinite(quantity) || quantity < 0) return null;
  return { quantity, unit: savedMachineryUsageUnit(row) };
}

export function machineryUsageMachines(db: Database, projectId: string): MachineryUsageMachine[] {
  const projected = projectVersionedEntries(db);
  const seen = new Set<string>();
  return projected.machines.filter(row => row.projectId === projectId).filter(row => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  }).map(row => ({ id: row.id, name: row.name, meterUnit: row.meterUnit === "Hours" || row.meterUnit === "Kilometres" ? row.meterUnit : "", status: row.status }));
}

export function machineryUsageDrafts(db: Database, projectId: string, date: string, fleet?: MachineryUsageMachine[]): MachineryUsageDraft[] {
  const saved = machineryUsageEntries(db, projectId).filter(row => row.date === date);
  const byMachine = new Map(saved.map(row => [row.values.machineId, row]));
  const machines = fleet ?? machineryUsageMachines(db, projectId);
  const active = machines.filter(machine => machine.status === "Active");
  const inactiveWithHistory = machines.filter(machine => machine.status !== "Active" && byMachine.has(machine.id));
  const known = new Set(machines.map(machine => machine.id));
  const historicalOnly = saved.filter(row => !known.has(row.values.machineId)).map(row => ({
    id: row.values.machineId, name: row.values.machineName || "Historical machine", meterUnit: "" as const, status: "Inactive",
  }));
  return [...active, ...inactiveWithHistory, ...historicalOnly].map(machine => {
    const row = byMachine.get(machine.id);
    const value = row?.values;
    const savedUnit = row && savedMachineryUsageUnit(row);
    return {
      machineId: machine.id,
      machineName: value?.machineName || machine.name,
      status: value?.status === "Used" || value?.status === "Not used" ? value.status : "Not recorded",
      method: value?.method === "Direct entry" ? "Direct entry" : "Meter readings",
      unit: savedUnit === "Hours" || savedUnit === "Kilometres" ? savedUnit : row && value?.status === "Used" ? "" : machine.meterUnit,
      configuredUnit: machine.meterUnit,
      opening: value?.opening ?? "",
      closing: value?.closing ?? "",
      quantity: value?.quantity ?? "",
      remarks: value?.remarks ?? "",
      saved: row,
    };
  });
}

export function machineryUsageValues(draft: MachineryUsageDraft, date: string): Record<string, string> {
  const common = { date, machineId: draft.machineId, machineName: draft.machineName.trim(), status: draft.status, remarks: draft.remarks.trim() };
  if (draft.status !== "Used") return { ...common, method: "", unit: "", opening: "", closing: "", quantity: "" };
  const savedUnit = draft.saved && savedMachineryUsageUnit(draft.saved);
  if (draft.saved?.values.status === "Used" && savedUnit !== "Hours" && savedUnit !== "Kilometres")
    throw new Error("This historical record cannot be edited without changing its original meter unit.");
  if (!draft.unit) throw new FieldValidationError("unit", `Choose Hours or Kilometres for ${draft.machineName}.`);
  if ((savedUnit === "Hours" || savedUnit === "Kilometres") && draft.unit !== savedUnit)
    throw new Error(`Preserve the saved ${savedUnit} unit for ${draft.machineName}.`);
  if (savedUnit !== "Hours" && savedUnit !== "Kilometres" && draft.configuredUnit && draft.unit !== draft.configuredUnit)
    throw new Error(`Use ${draft.configuredUnit} for ${draft.machineName}.`);
  const numeric = (fieldId: "opening" | "closing" | "quantity", label: string) => {
    const value = draft[fieldId];
    if (!value.trim()) throw new FieldValidationError(fieldId, `${label} is required for ${draft.machineName}.`);
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) throw new FieldValidationError(fieldId, `${label} must be zero or greater for ${draft.machineName}.`);
    return parsed;
  };
  if (draft.method === "Meter readings") {
    const opening = numeric("opening", "Opening reading");
    const closing = numeric("closing", "Closing reading");
    if (closing < opening) throw new FieldValidationError("closing", `Closing meter must be greater than or equal to opening meter for ${draft.machineName}.`);
    const quantity = calculatedMeterUsage(String(opening), String(closing))!;
    return { ...common, method: draft.method, unit: draft.unit, opening: String(opening), closing: String(closing), quantity: String(quantity) };
  }
  const quantity = numeric("quantity", "Usage");
  return { ...common, method: "Direct entry", unit: draft.unit, opening: "", closing: "", quantity: String(quantity) };
}

export function machineryUsageUnitIsLocked(draft: MachineryUsageDraft) {
  const savedUnit = draft.saved && savedMachineryUsageUnit(draft.saved);
  return !!draft.configuredUnit || savedUnit === "Hours" || savedUnit === "Kilometres";
}

export function pendingMachineryUsageDrafts(drafts: MachineryUsageDraft[], date: string) {
  return drafts.filter(row => {
    if (!row.saved) return row.status !== "Not recorded";
    const values = machineryUsageValues(row, date);
    return Object.entries(values).some(([key, value]) => row.saved?.values[key] !== value);
  });
}

export function acknowledgeMachineryUsageEntry(drafts: MachineryUsageDraft[], saved: VersionedTrackingEntry) {
  return drafts.map(row => row.machineId === saved.values.machineId ? { ...row, saved } : row);
}

export function machineryUsageForDate(db: Database, projectId: string, date: string) {
  return machineryUsageEntries(db, projectId).filter(row => row.date === date && recordedMachineryUsage(row) !== null);
}

/** A reference only: never fill a new entry or borrow a different meter unit. */
export function previousMachineryClosing(db: Database, projectId: string, machineId: string, date: string, unit: string) {
  if (!machineId || !date || !unit) return null;
  const history = machineryUsageEntries(db, projectId)
    .filter(row => row.values.machineId === machineId && row.date < date && row.values.status !== "Not used")
    .filter(row => !savedMachineryUsageUnit(row) || savedMachineryUsageUnit(row) === unit)
    .sort((a, b) => b.date.localeCompare(a.date));
  const previous = history[0];
  // Ambiguous and direct entries can already account for part of the gap.
  if (!previous || history[1]?.date === previous.date || previous.values.status !== "Used" ||
    previous.values.method !== "Meter readings" || savedMachineryUsageUnit(previous) !== unit) return null;
  const closingText = previous.values.closing?.trim();
  const closing = Number(closingText);
  if (!closingText || !Number.isFinite(closing) || closing < 0) return null;
  return { date: previous.date, closing, unit, ...(closingText === String(closing) ? {} : { closingText }) };
}

export function machineryUsageTotals(db: Database, projectId: string, from: string, to: string) {
  const machines = siteMachineRecords(db, projectId, null);
  const totals = new Map<string, { machineId: string; machineName: string; unit: string; quantity: number | null }>();
  for (const row of machineryUsageEntries(db, projectId)) {
    if (from && row.date < from || to && row.date > to) continue;
    const usage = recordedMachineryUsage(row);
    if (!usage) continue;
    const { machineId, machineName } = row.values;
    const { unit } = usage;
    const key = JSON.stringify([machineId, unit]);
    const current = totals.get(key);
    totals.set(key, { machineId, machineName: machineIdentity(machines.get(machineId)?.values, machineName || current?.machineName).name, unit,
      quantity: unit ? (current?.quantity ?? 0) + usage.quantity : null });
  }
  return [...totals.values()].sort((a, b) => a.machineName.localeCompare(b.machineName) || a.unit.localeCompare(b.unit));
}

export function machineryOverviewRows(
  machines: MachineryUsageMachine[],
  totals: ReturnType<typeof machineryUsageTotals>,
) {
  const byMachine = new Map<string, typeof totals>();
  for (const total of totals) byMachine.set(total.machineId, [...(byMachine.get(total.machineId) ?? []), total]);
  const distinctMachines = [...new Map(machines.map(machine => [machine.id, machine])).values()];
  const activeRows = distinctMachines.map(machine => ({
    id: machine.id,
    name: machine.name,
    totals: byMachine.get(machine.id) ?? [],
  }));
  const known = new Set(distinctMachines.map(machine => machine.id));
  const historicalRows = [...byMachine.entries()]
    .filter(([id]) => !known.has(id))
    .map(([id, recorded]) => ({ id, name: recorded[0].machineName, totals: recorded }));
  return [...activeRows, ...historicalRows];
}
