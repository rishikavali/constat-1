import type { Database } from "./models";
import { dieselAmount } from "./diesel-amount";
import { quantityDecimals } from "./quantity-display";
import { projectVersionedEntries } from "./versioned-tracking";
import type { MachineryUsageUnit } from "./machinery-usage";

const machineNameOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
export function compareMachineSummary(
  a: { id: string; name: string; identification?: string },
  b: { id: string; name: string; identification?: string },
) {
  return machineNameOrder.compare(a.name, b.name) ||
    machineNameOrder.compare(a.identification ?? "", b.identification ?? "") ||
    a.id.localeCompare(b.id);
}

export function machineSummaryDisambiguator(
  machine: { id: string; name: string; identification?: string },
  machines: { id: string; name: string; identification?: string }[],
) {
  const sameName = machines.filter(other => other.id !== machine.id && machineNameOrder.compare(other.name, machine.name) === 0);
  if (!sameName.length) return null;
  const identification = machine.identification?.trim();
  const sameIdentification = sameName.filter(other => machineNameOrder.compare(other.identification?.trim() ?? "", identification ?? "") === 0);
  if (!sameIdentification.length) return identification || `ID ${machine.id.slice(0, 8)}`;
  const shortId = machine.id.slice(0, 8);
  const idLabel = sameIdentification.some(other => other.id.slice(0, 8) === shortId) ? machine.id : shortId;
  return `${identification ? `${identification} · ` : ""}ID ${idLabel}`;
}

export type MachineDieselTotal = {
  machineId: string;
  litres: number;
  cost: number | null;
  records: number;
};

/** Aggregate fills independently of usage, keyed by the saved machine ID. */
export function machineDieselTotals(db: Database, projectId: string, from: string, to: string) {
  type Summary = MachineDieselTotal & { litreDecimals: number };
  const empty = (machineId: string): Summary => ({ machineId, litres: 0, litreDecimals: 0, cost: null, records: 0 });
  const byMachine = new Map<string, Summary>();
  let all = empty("");
  for (const row of projectVersionedEntries(db).diesel) {
    if (row.projectId !== projectId || (from && row.date < from) || (to && row.date > to)) continue;
    const amount = dieselAmount(row);
    const prior = byMachine.get(row.machineId) ?? empty(row.machineId);
    const decimals = quantityDecimals(row.litres);
    const merge = (current: Summary): Summary => ({
      ...current,
      litres: current.litres + row.litres,
      litreDecimals: Math.max(current.litreDecimals, decimals),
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
