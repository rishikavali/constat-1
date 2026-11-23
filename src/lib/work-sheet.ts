import { entryParameterValues, metricParameters, type CustomTrackingConfiguration, type CustomTrackingDefinition, type CustomTrackingEntry } from "./custom-tracking";
import type { VersionedTrackingEntry } from "./versioned-tracking";
import { z } from "zod";

export const WORK_QUANTITY = "work_sheet_quantity";
export const WORK_REMARKS = "work_sheet_remarks";
export const WORK_REMOVED = "work_sheet_removed";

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

export function workItemCurrentRate(events: WorkItemRateEvent[], definitionId: string, unit: string) {
  return events.filter(event => event.definitionId === definitionId && event.unit === unit)
    .toSorted((a, b) => b.effectiveAt.localeCompare(a.effectiveAt) || b.id.localeCompare(a.id))[0]?.rate;
}

export type PricedWorkTotal = { unit: string; quantity: number; rate: number | null; value: number | null };

export function workItemPricedTotalsForRange(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[],
  rateEvents: WorkItemRateEvent[], from: string, to: string): PricedWorkTotal[] {
  const byUnit = new Map<string, WorkItemRateEvent[]>();
  for (const event of rateEvents) if (event.projectId === definition.projectId && event.definitionId === definition.id) {
    const unitRates = byUnit.get(event.unit) ?? [];
    unitRates.push(event);
    byUnit.set(event.unit, unitRates);
  }
  for (const rates of byUnit.values()) rates.sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt) || a.id.localeCompare(b.id));
  const totals = new Map<string, PricedWorkTotal>();
  for (const entry of entries) {
    if (entry.projectId !== definition.projectId || entry.definitionId !== definition.id ||
      (from && entry.date < from) || (to && entry.date > to)) continue;
    const values = entryParameterValues(entry);
    if (values[WORK_REMOVED] === "Yes") continue;
    const rawQuantity = values[WORK_QUANTITY];
    const recordedField = entry.definition && metricParameters(entry.definition).find(field => field.id === WORK_QUANTITY);
    // Without the saved definition we cannot safely assign a historical unit.
    if (!recordedField || rawQuantity === undefined || rawQuantity.trim() === "" || !Number.isFinite(Number(rawQuantity))) continue;
    const unit = recordedField.unit;
    const rates = byUnit.get(unit) ?? [];
    // The first rate also prices earlier quantities in this same unit. Later
    // rates apply only to entries created after that rate was set.
    const rate = rates.findLast(event => event.effectiveAt <= entry.createdAt)?.rate ?? rates[0]?.rate ?? null;
    const key = JSON.stringify([unit, rate]);
    const row = totals.get(key) ?? { unit, quantity: 0, rate, value: rate === null ? null : 0 };
    row.quantity += Number(rawQuantity);
    if (rate !== null) row.value = (row.value ?? 0) + Number(rawQuantity) * rate;
    totals.set(key, row);
  }
  return [...totals.values()];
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

function totalsForDates(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], from: string, to: string) {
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
    records += 1;
    totals.set(field.unit, (totals.get(field.unit) ?? 0) + Number(quantity));
  }
  return { totals: [...totals].map(([unit, quantity]) => ({ unit, quantity })), records };
}

export function workItemTotals(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], date?: string) {
  return totalsForDates(definition, entries, date ?? "", date ?? "").totals;
}

export function workItemTotalsForRange(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], from: string, to: string) {
  return totalsForDates(definition, entries, from, to).totals;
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
