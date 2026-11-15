import type { Database } from "./models";
import {
  dropdownValueSchema, entryParameterValues, metricParameters,
  type CustomTrackingEntry, type TrackingParameter,
} from "./custom-tracking";
import { trackingMetricRole, visibleTrackingGroups } from "./tracking-group-navigation";

export type LinkedSource = { id: string; name: string; groupId: string };
export type LinkedChoice = { id: string; label: string; pickerLabel: string; active: boolean };

// The shortcut edits the same versioned Dropdown field as Edit form. Reusing
// its ID keeps existing entry snapshots and links intact.
export function linkActivityListField(
  parameters: TrackingParameter[], currentSourceId: string,
  source: LinkedSource | null, newFieldId: string,
): TrackingParameter[] {
  const current = parameters.find(field => field.dataType === "dropdown" && field.sourceMetricId === currentSourceId);
  if (!source) {
    return current && parameters.length > 1 ? parameters.filter(field => field.id !== current.id) : parameters;
  }
  const matching = parameters.find(field => field.dataType === "dropdown" && field.sourceMetricId === source.id);
  if (matching) return current && current.id !== matching.id
    ? parameters.filter(field => field.id !== current.id) : parameters;
  if (current) return parameters.map(field => field.id === current.id
    ? { ...field, sourceMetricId: source.id,
        name: field.name.startsWith("Select from ") ? `Select from ${source.name}` : field.name }
    : field);
  const untouchedStarter = parameters.length === 1 && !parameters[0].name.trim() &&
    parameters[0].dataType === "number" && !parameters[0].unit;
  return [{ id: newFieldId, name: `Select from ${source.name}`, dataType: "dropdown",
    unit: "", required: true, showOnDashboard: false, sourceMetricId: source.id, choices: [] },
    ...(untouchedStarter ? [] : parameters)];
}

const supportedBuiltIns = new Set(["machinery", "employees", "non-technical-employees"]);

export function linkedMetricSources(
  db: Database, projectId: string, permittedMetricIds: readonly string[] | null,
  excludeDefinitionId = "", groupId?: string,
): LinkedSource[] {
  return visibleTrackingGroups(db, projectId, permittedMetricIds, false)
    .filter(group => groupId === undefined || group.id === groupId)
    .flatMap(group => group.items.map(item => ({ ...item, groupId: group.id })))
    .filter(item => supportedBuiltIns.has(item.id) ||
      (item.id.startsWith("custom:") && item.id !== `custom:${excludeDefinitionId}` &&
        trackingMetricRole(db, projectId, item.id) === "register" &&
        db.customTrackingDefinitions.some(definition => definition.projectId === projectId &&
          definition.id === item.id.slice(7) && definition.status === "Active")))
    .map(item => ({ id: item.id, name: item.label, groupId: item.groupId }));
}

export function linkedActivitySourceLists(db: Database, projectId: string): Record<string, LinkedSource[]> {
  const sources = new Map(linkedMetricSources(db, projectId, null).map(source => [source.id, source]));
  return Object.fromEntries(db.customTrackingDefinitions
    .filter(definition => definition.projectId === projectId && definition.status === "Active" &&
      trackingMetricRole(db, projectId, `custom:${definition.id}`) === "activity")
    .map(definition => [`custom:${definition.id}`, [...new Set(metricParameters(definition)
      .map(field => field.sourceMetricId).filter((id): id is string => !!id))]
      .map(id => sources.get(id)).filter((source): source is LinkedSource => !!source)]));
}

function customRecordLabel(db: Database, entry: CustomTrackingEntry) {
  const definition = entry.definition ?? db.customTrackingDefinitions.find(row => row.id === entry.definitionId && row.projectId === entry.projectId);
  const values = entryParameterValues(entry);
  const fields = definition ? metricParameters(definition) : [];
  const usable = fields.filter(field => field.dataType === "text" && values[field.id]?.trim() &&
    !["status", "state"].includes(field.name.trim().toLowerCase()));
  // The configured name wins even when a description precedes it in the form.
  const first = usable.find(field => /^(name|.* name)$/i.test(field.name.trim()))
    ?? usable.find(field => /^title$/i.test(field.name.trim()))
    ?? usable.find(field => /^description$/i.test(field.name.trim()))
    ?? usable[0];
  return first ? values[first.id] : (values.value || `Record ${entry.id.slice(0, 8)}`);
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
  const rows: Array<{ id: string; label: string; active: boolean }> = [];
  if (sourceMetricId.startsWith("custom:")) {
    const definitionId = sourceMetricId.slice(7);
    for (const entry of db.customTrackingEntries.filter(row => row.projectId === projectId && row.definitionId === definitionId)) {
      const label = customRecordLabel(db, entry);
      rows.push({ id: entry.id, label, active: customRecordActive(db, entry) });
    }
  } else if (sourceMetricId === "machinery") {
    for (const machine of db.machines.filter(row => row.projectId === projectId))
      rows.push({ id: machine.id, label: machine.name, active: machine.status === "Active" });
    for (const entry of db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === "machinery"))
      rows.push({ id: entry.id, label: entry.values.name || `Machine ${entry.id.slice(0, 8)}`, active: entry.values.status === "Active" });
  } else if (sourceMetricId === "employees" || sourceMetricId === "non-technical-employees") {
    const employeeType = sourceMetricId === "employees" ? "Technical" : "Non-Technical";
    for (const employee of db.employees.filter(row => row.projectId === projectId && (row.employeeType ?? "Technical") === employeeType))
      rows.push({ id: employee.id, label: employee.name, active: employee.status === "Active" });
    for (const entry of db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === sourceMetricId))
      rows.push({ id: entry.id, label: entry.values.name || `Employee ${entry.id.slice(0, 8)}`, active: entry.values.status === "Active" });
  }
  return rows.map(row => ({ id: row.id, label: row.label, active: row.active,
    pickerLabel: row.label }));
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
