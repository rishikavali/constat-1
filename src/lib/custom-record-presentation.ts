import {
  entryParameterValues,
  metricParameters,
  type CustomTrackingDefinition,
  type CustomTrackingEntry,
  type TrackingParameter,
} from "./custom-tracking";

export type RecordedField = { key: string; parameter: TrackingParameter; heading: string };

export function recordedFieldLabel(parameter: Pick<TrackingParameter, "name" | "unit">) {
  const unit = parameter.unit?.trim();
  return unit && parameter.name.trim().toLocaleLowerCase() !== unit.toLocaleLowerCase()
    ? `${parameter.name} (${unit})`
    : parameter.name;
}

function fieldKey(parameter: TrackingParameter) {
  return JSON.stringify([parameter.id, parameter.name, parameter.dataType, parameter.unit, parameter.sourceMetricId ?? ""]);
}

export function recordedFields(
  entry: CustomTrackingEntry,
  current: CustomTrackingDefinition,
): TrackingParameter[] {
  if (entry.definition) return metricParameters(entry.definition);
  // An unversioned legacy record has no saved unit or field definition. Once
  // configuration has changed, displaying it under the current unit would
  // assert a conversion that never happened.
  if ((current.version ?? 1) > 1 || (current.configurationVersions?.length ?? 0) > 1)
    return Object.keys(entryParameterValues(entry)).map((id) => ({
      id,
      name: id === "value" ? "Earlier value (unit unavailable)" : `Earlier field ${id} (unit unavailable)`,
      dataType: "text" as const,
      unit: "",
      required: false,
      showOnDashboard: false,
    }));
  return metricParameters(current);
}

export function recordFieldColumns(
  current: CustomTrackingDefinition,
  entries: CustomTrackingEntry[],
): RecordedField[] {
  const fields = new Map<string, TrackingParameter>();
  for (const parameter of metricParameters(current)) fields.set(fieldKey(parameter), parameter);
  for (const entry of entries)
    for (const parameter of recordedFields(entry, current))
      fields.set(fieldKey(parameter), parameter);
  const columns = [...fields].map(([key, parameter]) => ({
    key,
    parameter,
    heading: recordedFieldLabel(parameter),
  }));
  const counts = new Map<string, number>();
  for (const column of columns) counts.set(column.heading, (counts.get(column.heading) ?? 0) + 1);
  const repeated = new Map<string, number>();
  return columns.map((column) => {
    if (counts.get(column.heading)! <= 1) return column;
    if (column.parameter.dataType === "dropdown" && column.parameter.sourceMetricId) {
      const listNumber = (repeated.get(column.heading) ?? 0) + 1;
      repeated.set(column.heading, listNumber);
      return { ...column, heading: `${column.heading} · list ${listNumber}` };
    }
    return { ...column, heading: `${column.heading} · ${column.parameter.dataType} ${column.parameter.id}` };
  });
}

export function recordedFieldValue(
  entry: CustomTrackingEntry,
  current: CustomTrackingDefinition,
  column: RecordedField,
): string | undefined {
  if (!recordedFields(entry, current).some((field) => fieldKey(field) === column.key)) return undefined;
  const value = entryParameterValues(entry)[column.parameter.id];
  return value === undefined || value.trim() === "" ? undefined : value;
}
