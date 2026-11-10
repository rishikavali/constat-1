import type { Database } from "./models";
import {
  dropdownValueSchema, entryParameterValues, metricParameters,
  type CustomTrackingEntry, type TrackingParameter,
} from "./custom-tracking";
import { trackingMetricRole, visibleTrackingGroups } from "./tracking-group-navigation";

export type LinkedSource = { id: string; name: string };
export type LinkedChoice = { id: string; label: string; pickerLabel: string; active: boolean };

const supportedBuiltIns = new Set(["machinery", "employees", "non-technical-employees"]);

export function linkedMetricSources(
  db: Database, projectId: string, permittedMetricIds: readonly string[] | null, excludeDefinitionId = "",
): LinkedSource[] {
  return visibleTrackingGroups(db, projectId, permittedMetricIds, false)
    .flatMap(group => group.items)
    .filter(item => supportedBuiltIns.has(item.id) ||
      (item.id.startsWith("custom:") && item.id !== `custom:${excludeDefinitionId}` &&
        trackingMetricRole(db, projectId, item.id) === "register" &&
        db.customTrackingDefinitions.some(definition => definition.projectId === projectId &&
          definition.id === item.id.slice(7) && definition.status === "Active")))
    .map(item => ({ id: item.id, name: item.label }));
}

function customRecordLabel(db: Database, entry: CustomTrackingEntry) {
  const definition = entry.definition ?? db.customTrackingDefinitions.find(row => row.id === entry.definitionId && row.projectId === entry.projectId);
  const values = entryParameterValues(entry);
  const fields = definition ? metricParameters(definition) : [];
  const usable = fields.filter(field => field.dataType === "text" && values[field.id]?.trim() &&
    !["status", "state"].includes(field.name.trim().toLowerCase()));
  const first = usable.find(field => /^(name|title|description|code|pier name|item name)$/i.test(field.name.trim())) ?? usable[0];
  const label = first ? values[first.id].trim() : (values.value?.trim() || `Record ${entry.id.slice(0, 8)}`);
  const second = usable.find(field => field.id !== first?.id);
  return { label: label.slice(0, 200), detail: second ? values[second.id].trim().slice(0, 100) : entry.date };
}

function customRecordActive(db: Database, entry: CustomTrackingEntry) {
  const definition = entry.definition ?? db.customTrackingDefinitions.find(row => row.id === entry.definitionId && row.projectId === entry.projectId);
  if (!definition || entry.archivedAt) return false;
  const values = entryParameterValues(entry);
  return !metricParameters(definition).some(field =>
    field.dataType === "text" && /^(status|state)$/i.test(field.name.trim()) &&
    /^(inactive|archived|removed)$/i.test(values[field.id]?.trim() ?? ""));
}

export function linkedMetricChoices(db: Database, projectId: string, sourceMetricId: string): LinkedChoice[] {
  const rows: Array<{ id: string; label: string; detail: string; active: boolean }> = [];
  if (sourceMetricId.startsWith("custom:")) {
    const definitionId = sourceMetricId.slice(7);
    for (const entry of db.customTrackingEntries.filter(row => row.projectId === projectId && row.definitionId === definitionId)) {
      const { label, detail } = customRecordLabel(db, entry);
      rows.push({ id: entry.id, label, detail, active: customRecordActive(db, entry) });
    }
  } else if (sourceMetricId === "machinery") {
    for (const machine of db.machines.filter(row => row.projectId === projectId))
      rows.push({ id: machine.id, label: machine.name, detail: [machine.identification, machine.type].filter(Boolean).join(" · "), active: machine.status === "Active" });
    for (const entry of db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === "machinery"))
      rows.push({ id: entry.id, label: entry.values.name || `Machine ${entry.id.slice(0, 8)}`,
        detail: [entry.values.identification, entry.values.type].filter(Boolean).join(" · "), active: entry.values.status === "Active" });
  } else if (sourceMetricId === "employees" || sourceMetricId === "non-technical-employees") {
    const employeeType = sourceMetricId === "employees" ? "Technical" : "Non-Technical";
    for (const employee of db.employees.filter(row => row.projectId === projectId && (row.employeeType ?? "Technical") === employeeType))
      rows.push({ id: employee.id, label: employee.name, detail: [employee.code, employee.designation].filter(Boolean).join(" · "), active: employee.status === "Active" });
    for (const entry of db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === sourceMetricId))
      rows.push({ id: entry.id, label: entry.values.name || `Employee ${entry.id.slice(0, 8)}`,
        detail: [entry.values.code, entry.values.designation].filter(Boolean).join(" · "), active: entry.values.status === "Active" });
  }
  return rows.map(row => ({ id: row.id, label: row.label.slice(0, 200), active: row.active,
    pickerLabel: [row.label, row.detail, row.id.slice(0, 8)].filter(Boolean).join(" · ") }));
}

export function linkedFieldValue(sourceMetricId: string, choice: Pick<LinkedChoice, "id" | "label">) {
  return JSON.stringify({ kind: "record", sourceMetricId, recordId: choice.id, label: choice.label });
}

export function inlineDropdownValue(choice: { id: string; label: string }) {
  return JSON.stringify({ kind: "choice", choiceId: choice.id, label: choice.label });
}

export function parseDropdownValue(value: string | undefined) {
  if (!value) return null;
  try { return dropdownValueSchema.parse(JSON.parse(value)); }
  catch { return null; }
}

export function dropdownFieldLabel(
  db: Database, projectId: string, parameter: TrackingParameter, value: string | undefined,
  permittedMetricIds: readonly string[] | null,
) {
  const reference = parseDropdownValue(value);
  if (!reference) return undefined;
  if (reference.kind === "choice")
    return parameter.choices?.find(choice => choice.id === reference.choiceId)?.label ?? reference.label;
  if (reference.sourceMetricId !== parameter.sourceMetricId) return undefined;
  const permitted = linkedMetricSources(db, projectId, permittedMetricIds).some(source => source.id === reference.sourceMetricId);
  return permitted
    ? linkedMetricChoices(db, projectId, reference.sourceMetricId).find(choice => choice.id === reference.recordId)?.label ?? reference.label
    : reference.label;
}

export function validateLinkedDropdownRecord(
  db: Database, entry: CustomTrackingEntry, previous: CustomTrackingEntry | undefined,
  permittedMetricIds: readonly string[] | null,
) {
  for (const field of metricParameters(entry.definition ?? db.customTrackingDefinitions.find(row =>
    row.id === entry.definitionId && row.projectId === entry.projectId)!)) {
    if (field.dataType !== "dropdown" || !field.sourceMetricId) continue;
    const value = entryParameterValues(entry)[field.id];
    if (!value || value === (previous ? entryParameterValues(previous)[field.id] : undefined)) continue;
    const selected = parseDropdownValue(value);
    if (!selected || selected.kind !== "record" || selected.sourceMetricId !== field.sourceMetricId ||
      !linkedMetricSources(db, entry.projectId, permittedMetricIds).some(source => source.id === field.sourceMetricId) ||
      !linkedMetricChoices(db, entry.projectId, field.sourceMetricId).some(choice => choice.id === selected.recordId && choice.active))
      throw new Error(`${field.name} must use an active source record you can view on this site.`);
  }
}
