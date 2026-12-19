import { materialEntryUnit, type SiteMaterial } from "./custom-material";
import { entryParameterValues, type CustomTrackingEntry } from "./custom-tracking";
import { defaultMetricConfiguration, materialMetricIds } from "./default-tracking";
import { units, type Database, type MaterialTransaction } from "./models";
import { recordDefinition, type VersionedTrackingEntry } from "./versioned-tracking";

export type MaterialLogRow = {
  id: string;
  date: string;
  material: SiteMaterial;
  type: string;
  quantity: string | number;
  unit: string;
  search: (string | undefined)[];
  record: MaterialTransaction | VersionedTrackingEntry | CustomTrackingEntry;
};

/** Keep the source record for its own details and edit workflow. */
export function materialLogRows(db: Database, projectId: string, visible: SiteMaterial[]) {
  const byId = new Map(visible.map(material => [material.item.id, material]));
  const rows: MaterialLogRow[] = [];
  for (const record of db.transactions) {
    // Projected transactions are represented by their original configured entries below.
    if (record.projectId !== projectId || record.versionedEntryId) continue;
    const material = byId.get(materialMetricIds[record.material]);
    if (!material?.legacyId) continue;
    const unit = record.trackingDefinition
      ? recordDefinition(record, defaultMetricConfiguration(db, projectId, material.legacyId))
        .parameters.find(field => field.id === "quantity")?.unit ?? ""
      : units[record.material];
    rows.push({ id: record.id, date: record.date, material, record, type: record.type, quantity: record.quantity, unit,
      search: [record.supplier, record.reference, record.vehicle, record.area, record.notes, ...Object.values(record.trackingValues ?? {})] });
  }
  for (const record of db.defaultTrackingEntries) {
    if (record.projectId !== projectId) continue;
    const material = byId.get(record.metricId);
    if (!material?.legacyId) continue;
    const unit = record.definition.parameters.find(field => field.id === "quantity")?.unit ?? "";
    rows.push({ id: record.id, date: record.date, material, record, type: record.values.type, quantity: record.values.quantity,
      unit, search: [record.definition.name, ...Object.values(record.values)] });
  }
  for (const record of db.customTrackingEntries) {
    if (record.projectId !== projectId || record.archivedAt) continue;
    const material = byId.get(`custom:${record.definitionId}`);
    if (!material?.definition) continue;
    const values = entryParameterValues(record);
    rows.push({ id: record.id, date: record.date, material, record, type: values.type, quantity: values.quantity,
      unit: materialEntryUnit(record, material.definition), search: [record.definition?.name, ...Object.values(values)] });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.record.createdAt.localeCompare(a.record.createdAt) || a.id.localeCompare(b.id));
}
