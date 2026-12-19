import { entryParameterValues, metricParameters, type CustomTrackingConfiguration, type CustomTrackingDefinition, type CustomTrackingEntry } from "./custom-tracking";
import type { VersionedTrackingEntry } from "./versioned-tracking";
import { z } from "zod";

export const WORK_QUANTITY = "work_sheet_quantity";
export const WORK_REMARKS = "work_sheet_remarks";
export const WORK_REMOVED = "work_sheet_removed";
export const WORK_RATE_CHANGE_HINT = "Changing this rate updates the value of all existing and future entries for this work item.";

export const workItemRateEventSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  definitionId: z.string().min(1),
  unit: z.string().trim().min(1).max(50),
  rate: z.number().finite().min(0).max(1e12),
  effectiveAt: z.string().datetime(),
});
export type WorkItemRateEvent = z.infer<typeof workItemRateEventSchema>;

export function workItemUnit(definition: CustomTrackingConfiguration) {
  return metricParameters(definition).find(field => field.id === WORK_QUANTITY)?.unit ?? "";
}

export function workEntryUnit(entry: CustomTrackingEntry) {
  return entry.definition ? workItemUnit(entry.definition) : "";
}

export function workItemRatesForSite(events: readonly WorkItemRateEvent[], projectId: string) {
  const latest = new Map<string, Map<string, WorkItemRateEvent>>();
  for (const event of events) {
    if (event.projectId !== projectId) continue;
    const units = latest.get(event.definitionId) ?? new Map<string, WorkItemRateEvent>();
    const saved = units.get(event.unit);
    if (!saved || event.effectiveAt > saved.effectiveAt || (event.effectiveAt === saved.effectiveAt && event.id > saved.id))
      units.set(event.unit, event);
    latest.set(event.definitionId, units);
  }
  return (definitionId: string, unit: string) => latest.get(definitionId)?.get(unit)?.rate;
}

export type PricedWorkTotal = { unit: string; quantity: number; rate: number | null; value: number | null };

export function workItemPricedTotalsForRange(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[],
  rateFor: ReturnType<typeof workItemRatesForSite>, from: string, to: string, onQuantity?: QuantityObserver): PricedWorkTotal[] {
  return workItemTotalsForRange(definition, entries, from, to, onQuantity).map(line => {
    const rate = rateFor(definition.id, line.unit) ?? null;
    return { ...line, rate, value: rate === null ? null : line.quantity * rate };
  });
}


export function isWorkItem(definition: CustomTrackingConfiguration) {
  const fields = metricParameters(definition);
  return fields.some(field => field.id === WORK_QUANTITY && field.dataType === "number") &&
    fields.some(field => field.id === WORK_REMARKS && field.dataType === "text") &&
    fields.some(field => field.id === WORK_REMOVED && field.dataType === "yes_no");
}

export const WORK_QUANTITY_NONNEGATIVE_MESSAGE = "Quantity executed must be 0 or greater";

/** Validate new writes without rewriting or rejecting historical records on load. */
export function validateWorkItemQuantity(definition: CustomTrackingConfiguration, entry: CustomTrackingEntry) {
  if (!isWorkItem(definition) && !(entry.definition && isWorkItem(entry.definition))) return;
  const quantity = entryParameterValues(entry)[WORK_QUANTITY]?.trim();
  if (quantity && Number.isFinite(Number(quantity)) && Number(quantity) < 0)
    throw new Error(WORK_QUANTITY_NONNEGATIVE_MESSAGE);
}

type QuantityObserver = (unit: string, quantity: string) => void;

function totalsForDates(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], from: string, to: string,
  onQuantity?: QuantityObserver) {
  const totals = new Map<string, number>();
  let records = 0;
  for (const entry of entries) {
    if (entry.projectId !== definition.projectId || entry.definitionId !== definition.id ||
      (from && entry.date < from) || (to && entry.date > to)) continue;
    const values = entryParameterValues(entry);
    if (values[WORK_REMOVED] === "Yes") continue;
    const quantity = values[WORK_QUANTITY];
    const field = entry.definition && metricParameters(entry.definition).find(item => item.id === WORK_QUANTITY);
    // Old records without a snapshot cannot safely inherit a changed unit.
    if (!field || quantity === undefined || quantity.trim() === "" || !Number.isFinite(Number(quantity))) continue;
    onQuantity?.(field.unit, quantity);
    records += 1;
    totals.set(field.unit, (totals.get(field.unit) ?? 0) + Number(quantity));
  }
  return { totals: [...totals].map(([unit, quantity]) => ({ unit, quantity })), records };
}

export function workItemTotals(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], date?: string) {
  return totalsForDates(definition, entries, date ?? "", date ?? "").totals;
}

export function workItemTotalsForRange(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], from: string, to: string,
  onQuantity?: QuantityObserver) {
  return totalsForDates(definition, entries, from, to, onQuantity).totals;
}

export function workItemSummaryForRange(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], from: string, to: string) {
  return totalsForDates(definition, entries, from, to);
}

export function legacyWorkTotals(entries: VersionedTrackingEntry[]) {
  const rows = new Map<string, { id: string; description: string; totals: Map<string, number> }>();
  for (const entry of entries) {
    if (!entry.workTypeId) continue;
    const quantity = entry.values.quantity;
    if (quantity === undefined || quantity.trim() === "" || !Number.isFinite(Number(quantity))) continue;
    const item = rows.get(entry.workTypeId) ?? {
      id: entry.workTypeId, description: entry.values.description || "Earlier work item", totals: new Map<string, number>(),
    };
    const unit = entry.values.unit ?? "";
    item.totals.set(unit, (item.totals.get(unit) ?? 0) + Number(quantity));
    rows.set(entry.workTypeId, item);
  }
  return [...rows.values()].map(row => ({ ...row, totals: [...row.totals].map(([unit, quantity]) => ({ unit, quantity })) }));
}
