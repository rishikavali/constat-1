import type { Database } from "./models";
import { customEntryDefinition, entryParameterValues, type CustomTrackingDefinition, type CustomTrackingEntry } from "./custom-tracking";
import { defaultMetricConfiguration } from "./default-tracking";
import { permittedTrackingItems } from "./tracking-access";
import { isLegacyMaterial, siteTrackingWorkspace, workspaceTrackingItems, type legacyMaterialIds } from "./tracking-workspace";

/** A material is a site tracker with receipt/consumption fields, not a global catalog item. */
export function isCustomMaterial(db: Database, definition: CustomTrackingDefinition) {
  const placement = siteTrackingWorkspace(db, definition.projectId).customItems.find(item => item.definitionId === definition.id);
  const fields = definition.parameters ?? [];
  return placement?.group === "Materials" &&
    fields.some(field => field.id === "type" && field.dataType === "text" && field.required) &&
    fields.some(field => field.id === "quantity" && field.dataType === "number" && field.required) &&
    fields.some(field => field.id === "supplier" && field.dataType === "text") &&
    fields.some(field => field.id === "reference" && field.dataType === "text") &&
    fields.some(field => field.id === "notes" && field.dataType === "text");
}

export type SiteMaterial = {
  item: ReturnType<typeof workspaceTrackingItems>[number];
  unit: string;
} & ({ legacyId: typeof legacyMaterialIds[number]; definition?: never } |
  { definition: CustomTrackingDefinition; legacyId?: never });

export function siteMaterials(db: Database, projectId: string, viewIds: readonly string[] | null,
  options: { includeInactive?: boolean } = {}): SiteMaterial[] {
  const definitions = new Map(db.customTrackingDefinitions.filter(row => row.projectId === projectId).map(row => [`custom:${row.id}`, row]));
  return permittedTrackingItems(workspaceTrackingItems(db, projectId), viewIds).flatMap((item): SiteMaterial[] => {
    if (item.group !== "Materials") return [];
    if (isLegacyMaterial(item.id)) {
      const fields = defaultMetricConfiguration(db, projectId, item.id).parameters;
      const quantity = fields.find(field => field.id === "quantity" && field.dataType === "number");
      return quantity && fields.some(field => field.id === "type" && field.dataType === "text")
        ? [{ item, unit: quantity.unit, legacyId: item.id }] : [];
    }
    const definition = definitions.get(item.id);
    const quantity = definition?.parameters?.find(field => field.id === "quantity" && field.dataType === "number");
    return definition && (definition.status === "Active" || options.includeInactive) && quantity && isCustomMaterial(db, definition)
      ? [{ item, unit: quantity.unit, definition }] : [];
  });
}

export function materialEntryUnit(entry: CustomTrackingEntry, current: CustomTrackingDefinition) {
  return customEntryDefinition(entry, current).parameters?.find(field => field.id === "quantity")?.unit ?? "";
}

export function customMaterialStock(entries: CustomTrackingEntry[], definition: CustomTrackingDefinition, from = "", to = "") {
  const totals = new Map<string, { unit: string; received: number; consumed: number; count: number }>();
  for (const entry of entries) {
    if (entry.projectId !== definition.projectId || entry.definitionId !== definition.id || entry.archivedAt ||
        (from && entry.date < from) || (to && entry.date > to)) continue;
    const values = entryParameterValues(entry);
    if (values.type !== "Received" && values.type !== "Consumed") continue;
    if (!values.quantity?.trim() || !Number.isFinite(Number(values.quantity))) continue;
    const unit = materialEntryUnit(entry, definition);
    const total = totals.get(unit) ?? { unit, received: 0, consumed: 0, count: 0 };
    total[values.type === "Received" ? "received" : "consumed"] += Number(values.quantity);
    total.count++;
    totals.set(unit, total);
  }
  return [...totals.values()].map(row => ({ ...row, available: row.received - row.consumed }));
}

export function validateCustomMaterialStock(db: Database, definition: CustomTrackingDefinition, entry: CustomTrackingEntry) {
  const values = entryParameterValues(entry);
  const quantity = Number(values.quantity);
  if (!values.quantity?.trim() || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1e12)
    throw new Error("Quantity must be a positive number.");
  if (values.type !== "Received" && values.type !== "Consumed")
    throw new Error("Choose Received or Consumed.");
  const unit = materialEntryUnit(entry, definition);
  const balance = customMaterialStock(db.customTrackingEntries.filter(row => row.id !== entry.id), definition)
    .find(row => row.unit === unit)?.available ?? 0;
  if (balance + (values.type === "Received" ? quantity : -quantity) < -1e-6)
    throw new Error(`Insufficient stock in ${unit}. Incompatible units are kept separate.`);
}
