import type { Database, DieselLog, Machine } from "./models";
import { isCalendarDay } from "./dashboard-date-range";

type MeterLog = Pick<DieselLog, "id" | "projectId" | "machineId" | "date" | "createdAt" | "meterReading" | "meterUnit">;

export function dieselMeterHistory(db: Pick<Database, "diesel" | "defaultTrackingEntries">): MeterLog[] {
  const versioned = db.defaultTrackingEntries.flatMap((entry) => {
    if (entry.metricId !== "diesel" || !entry.values.machineId || !entry.values.meterReading?.trim()) return [];
    const reading = Number(entry.values.meterReading);
    if (!Number.isFinite(reading)) return [];
    const snapshotUnit = entry.definition.parameters.find((field) => field.id === "meterReading")?.unit;
    return [{
      id: entry.id, projectId: entry.projectId, machineId: entry.values.machineId,
      date: entry.date, createdAt: entry.createdAt, meterReading: reading,
      meterUnit: entry.meterUnit ?? explicitDieselMeterUnit(snapshotUnit),
    }];
  });
  return [...db.diesel, ...versioned];
}

export function previousDieselMeterReading(
  logs: MeterLog[],
  projectId: string,
  machineId: string,
  entryDate: string,
  editingId?: string,
): MeterLog | undefined {
  if (!machineId || !isCalendarDay(entryDate)) return undefined;
  return logs
    .filter((log) => log.projectId === projectId && log.machineId === machineId &&
      log.id !== editingId && log.date < entryDate && Number.isFinite(log.meterReading))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))[0];
}

export function explicitDieselMeterUnit(configuredUnit: string | undefined): string {
  const unit = configuredUnit?.trim() ?? "";
  return unit.toLowerCase() === "machine meter" ? "" : unit;
}

export function meterUnitPhrase(unit: string): string {
  if (unit === "Hours") return "hours";
  if (unit === "Kilometres") return "kilometres";
  return unit;
}

export function dieselMeterReadingLabel(name: string, unit: string): string {
  return unit ? `${name} (${meterUnitPhrase(unit)})` : name;
}

export function dieselEntryMeterUnit(
  machine: Pick<Machine, "id" | "meterUnit"> | undefined,
  configuredUnit: string,
  selectedMachineId: string,
  existing?: Pick<DieselLog, "machineId" | "meterUnit">,
): string {
  // Editing a saved reading must not pick up a later machine/configuration change.
  if (existing?.machineId === selectedMachineId) return existing.meterUnit ?? "";
  return machine?.meterUnit || explicitDieselMeterUnit(configuredUnit);
}

export function lowerMeterReadingWarning(
  value: unknown,
  currentUnit: string,
  previous?: Pick<MeterLog, "meterReading" | "meterUnit">,
): boolean {
  if (!previous || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1e12)
    return false;
  // An unknown unit cannot be safely compared with a known one.
  if (currentUnit.trim().toLowerCase() !== (previous.meterUnit ?? "").trim().toLowerCase()) return false;
  return value < previous.meterReading;
}
