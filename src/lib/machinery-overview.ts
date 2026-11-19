import type { Database } from "./models";
import { dieselAmount } from "./diesel-amount";
import { projectVersionedEntries } from "./versioned-tracking";
import type { MachineryUsageUnit } from "./machinery-usage";

export type MachineDieselTotal = {
  machineId: string;
  litres: number;
  cost: number | null;
  records: number;
};

/** Aggregate fills independently of usage, keyed by the saved machine ID. */
export function machineDieselTotals(db: Database, projectId: string, from: string, to: string) {
  const byMachine = new Map<string, MachineDieselTotal>();
  let all: MachineDieselTotal = { machineId: "", litres: 0, cost: null, records: 0 };
  for (const row of projectVersionedEntries(db).diesel) {
    if (row.projectId !== projectId || (from && row.date < from) || (to && row.date > to)) continue;
    const amount = dieselAmount(row);
    const prior = byMachine.get(row.machineId) ?? { machineId: row.machineId, litres: 0, cost: null, records: 0 };
    const merge = (current: MachineDieselTotal): MachineDieselTotal => ({
      ...current,
      litres: current.litres + row.litres,
      cost: amount === null || (current.records > 0 && current.cost === null)
        ? null : (current.cost ?? 0) + amount,
      records: current.records + 1,
    });
    byMachine.set(row.machineId, merge(prior));
    all = merge(all);
  }
  return { byMachine, all };
}

export function machineAverageMileage(unit: MachineryUsageUnit, quantity: number, diesel?: MachineDieselTotal) {
  if (!Number.isFinite(quantity) || quantity < 0 || !diesel?.records || !Number.isFinite(diesel.litres)) return null;
  if (unit === "Hours") return quantity > 0 ? diesel.litres / quantity : null;
  return diesel.litres > 0 ? quantity / diesel.litres : null;
}
