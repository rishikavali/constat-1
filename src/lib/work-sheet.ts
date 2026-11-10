import { entryParameterValues, metricParameters, type CustomTrackingDefinition, type CustomTrackingEntry } from "./custom-tracking";
import type { VersionedTrackingEntry } from "./versioned-tracking";

export const WORK_QUANTITY = "work_sheet_quantity";
export const WORK_REMARKS = "work_sheet_remarks";
export const WORK_REMOVED = "work_sheet_removed";

export function isWorkItem(definition: CustomTrackingDefinition) {
  const fields = metricParameters(definition);
  return fields.some(field => field.id === WORK_QUANTITY && field.dataType === "number") &&
    fields.some(field => field.id === WORK_REMARKS && field.dataType === "text") &&
    fields.some(field => field.id === WORK_REMOVED && field.dataType === "yes_no");
}

function totalsForDates(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], from: string, to: string) {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    if (entry.projectId !== definition.projectId || entry.definitionId !== definition.id ||
      (from && entry.date < from) || (to && entry.date > to)) continue;
    const values = entryParameterValues(entry);
    if (values[WORK_REMOVED] === "Yes") continue;
    const quantity = values[WORK_QUANTITY];
    const field = entry.definition && metricParameters(entry.definition).find(item => item.id === WORK_QUANTITY);
    // Old records without a snapshot cannot safely inherit a changed unit.
    if (!field || quantity === undefined || quantity.trim() === "" || !Number.isFinite(Number(quantity))) continue;
    totals.set(field.unit, (totals.get(field.unit) ?? 0) + Number(quantity));
  }
  return [...totals].map(([unit, quantity]) => ({ unit, quantity }));
}

export function workItemTotals(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], date?: string) {
  return totalsForDates(definition, entries, date ?? "", date ?? "");
}

export function workItemTotalsForRange(definition: CustomTrackingDefinition, entries: CustomTrackingEntry[], from: string, to: string) {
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
