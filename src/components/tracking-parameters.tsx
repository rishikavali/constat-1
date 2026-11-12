"use client";
import { SmartSelect } from "./smart-select";
import { Plus, Trash2, ArrowUp, ArrowDown, ChevronDown } from "lucide-react";
import {
  customTrackingDataTypes,
  customTrackingTypeLabels,
  type TrackingParameter,
} from "@/lib/custom-tracking";
import { newId } from "@/lib/id";
import { Button, Field } from "./ui";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { LinkedSource } from "@/lib/linked-metric";
export const newParameter = (): TrackingParameter => ({
  id: newId(),
  name: "",
  dataType: "number",
  unit: "",
  required: true,
  showOnDashboard: false,
});
export function invalidTrackingField(
  issues: readonly { path: readonly PropertyKey[] }[],
  parameters: TrackingParameter[],
  nonce: number,
) {
  const path = issues[0]?.path;
  if (path?.[0] !== "parameters") return undefined;
  const index = typeof path[1] === "number" ? path[1] : 0;
  const field = parameters[index];
  return field ? { id: field.id, key: typeof path[2] === "string" ? path[2] : "name", nonce } : undefined;
}
export function MetricParametersEditor({
  parameters,
  setParameters,
  lockedReason,
  fixedSettings,
  maxParameters = 20,
  defaultFields = false,
  reorderable = false,
  linkSources,
  invalidField,
  expandedId,
  setExpandedId,
}: {
  parameters: TrackingParameter[];
  setParameters: Dispatch<SetStateAction<TrackingParameter[]>>;
  lockedReason?: (parameter: TrackingParameter) => string | undefined;
  fixedSettings?: (parameter: TrackingParameter) => boolean;
  maxParameters?: number;
  defaultFields?: boolean;
  reorderable?: boolean;
  linkSources?: LinkedSource[];
  invalidField?: { id: string; key?: string; nonce: number };
  expandedId: string | null;
  setExpandedId: Dispatch<SetStateAction<string | null>>;
}) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!invalidField || expandedId !== invalidField.id) return;
    const frame = requestAnimationFrame(() => {
      const row = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-field-id]") ?? [])
        .find(element => element.dataset.fieldId === invalidField.id);
      (row?.querySelector<HTMLElement>(`[data-field-control="${invalidField.key ?? "name"}"]`)
        ?? row?.querySelector<HTMLElement>("[data-field-control=name]"))?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [expandedId, invalidField]);
  useEffect(() => {
    if (!focusId || expandedId !== focusId) return;
    const frame = requestAnimationFrame(() => {
      const row = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-field-id]") ?? [])
        .find(element => element.dataset.fieldId === focusId);
      const target = row?.querySelector<HTMLElement>("[data-field-control=name]");
      target?.focus();
      setFocusId(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [expandedId, focusId]);
  const update = (id: string, changes: Partial<TrackingParameter>) =>
    setParameters((rows) =>
      rows.map((row) => (row.id === id ? { ...row, ...changes } : row)),
    );
  const renderParameters = (rows: TrackingParameter[]) =>
    rows.map((parameter) => {
      const index = parameters.findIndex((p) => p.id === parameter.id);
      const locked = !!lockedReason?.(parameter);
      const expanded = expandedId === parameter.id;
      return (
        <div className="metric-parameter" key={parameter.id} data-field-id={parameter.id}>
          <button type="button" className="metric-parameter-toggle" aria-expanded={expanded}
            aria-controls={`tracking-field-${parameter.id}`} onClick={() => setExpandedId(expanded ? null : parameter.id)}>
            <span className="metric-parameter-name">{parameter.name || `New field ${index + 1}`}</span>
            <span className="metric-parameter-summary">{customTrackingTypeLabels[parameter.dataType]}{parameter.unit ? ` · ${parameter.unit}` : ""} · {parameter.required ? "Required" : "Optional"}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <div id={`tracking-field-${parameter.id}`} className="metric-parameter-content" hidden={!expanded}>
          {lockedReason?.(parameter) && (
            <p className="tracking-guidance">{lockedReason(parameter)}</p>
          )}
          <div className="form-grid">
            <Field label="Field name" required>
              <input
                data-field-control="name"
                required
                maxLength={200}
                value={parameter.name}
                onChange={(e) => update(parameter.id, { name: e.target.value })}
              />
            </Field>
            <Field label="Type" required>
              <SmartSelect
                data-field-control="dataType"
                disabled={locked}
                value={parameter.dataType}
                onChange={(e) =>
                  update(parameter.id, {
                    dataType: e.target.value as TrackingParameter["dataType"],
                    unit: "",
                    showOnDashboard: false,
                    sourceMetricId: undefined,
                    choices: e.target.value === "dropdown" ? [{ id: newId(), label: "" }] : undefined,
                  })
                }
              >
                {customTrackingDataTypes.filter(type => type !== "dropdown" || linkSources !== undefined).map((type) => (
                  <option value={type} key={type}>
                    {customTrackingTypeLabels[type]}
                  </option>
                ))}
              </SmartSelect>
            </Field>
            {parameter.dataType === "number" && (
              <Field label="Unit">
                <input
                  data-field-control="unit"
                  disabled={locked}
                  maxLength={50}
                  value={parameter.unit}
                  placeholder="e.g. kg, holes, hours"
                  onChange={(e) =>
                    update(parameter.id, { unit: e.target.value })
                  }
                />
              </Field>
            )}
            {parameter.dataType === "dropdown" && (
              <Field label="Choices from" required>
                <SmartSelect disabled={locked} value={parameter.sourceMetricId ? "metric" : "choices"}
                  onChange={(event) => update(parameter.id, event.target.value === "metric"
                    ? { sourceMetricId: "", choices: [] }
                    : { sourceMetricId: undefined, choices: [{ id: newId(), label: "" }] })}>
                  <option value="choices">Enter choices</option>
                  <option value="metric">Use existing list</option>
                </SmartSelect>
              </Field>
            )}
            {parameter.dataType === "dropdown" && parameter.sourceMetricId !== undefined && (
              <Field label="Source metric" required>
                <SmartSelect required disabled={locked} data-field-control="sourceMetricId" value={parameter.sourceMetricId ?? ""}
                  onChange={(event) => update(parameter.id, { sourceMetricId: event.target.value })}>
                  <option value="">Choose a metric on this site</option>
                  {parameter.sourceMetricId && !linkSources?.some(source => source.id === parameter.sourceMetricId) &&
                    <option value={parameter.sourceMetricId}>Earlier source (not available for new entries)</option>}
                  {(linkSources ?? []).map(source => <option key={source.id} value={source.id}>{source.name}</option>)}
                </SmartSelect>
              </Field>
            )}
          </div>
          {parameter.dataType === "dropdown" && parameter.sourceMetricId === undefined &&
            <div className="dropdown-choice-editor" aria-label={`${parameter.name || `Field ${index + 1}`} choices`}>
              {(parameter.choices ?? []).map((choice, choiceIndex) =>
                <div className="dropdown-choice-row" key={choice.id}>
                  <input required maxLength={200} data-field-control="choices" aria-label={`Choice ${choiceIndex + 1}`} placeholder={`Choice ${choiceIndex + 1}`}
                    value={choice.label} onChange={event => update(parameter.id, {
                      choices: (parameter.choices ?? []).map(item => item.id === choice.id ? { ...item, label: event.target.value } : item),
                    })} />
                  <Button type="button" variant="secondary" disabled={locked || (parameter.choices?.length ?? 0) <= 1}
                    aria-label={`Remove choice ${choiceIndex + 1}`} onClick={() => update(parameter.id, {
                      choices: (parameter.choices ?? []).filter(item => item.id !== choice.id),
                    })}>Remove</Button>
                </div>)}
              <Button type="button" variant="secondary" disabled={locked || (parameter.choices?.length ?? 0) >= 100}
                onClick={() => update(parameter.id, { choices: [...(parameter.choices ?? []), { id: newId(), label: "" }] })}>
                <Plus size={14} /> Add choice
              </Button>
            </div>}
          {parameter.dataType === "dropdown" && parameter.sourceMetricId !== undefined && linkSources?.length === 0 &&
            <p className="tracking-guidance">No other active lists are available on this site. Add a source metric first.</p>}
          <div className="metric-parameter-options">
            {reorderable && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={`Move ${parameter.name || `field ${index + 1}`} up`}
                  disabled={index === 0}
                  onClick={() =>
                    setParameters((rows) => {
                      const result = [...rows];
                      [result[index - 1], result[index]] = [
                        result[index],
                        result[index - 1],
                      ];
                      return result;
                    })
                  }
                >
                  <ArrowUp size={14} /> Up
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={`Move ${parameter.name || `field ${index + 1}`} down`}
                  disabled={index === parameters.length - 1}
                  onClick={() =>
                    setParameters((rows) => {
                      const result = [...rows];
                      [result[index + 1], result[index]] = [
                        result[index],
                        result[index + 1],
                      ];
                      return result;
                    })
                  }
                >
                  <ArrowDown size={14} /> Down
                </Button>
              </>
            )}

            <label className="tracking-checkbox">
              <input
                type="checkbox"
                disabled={fixedSettings?.(parameter)}
                checked={parameter.required}
                onChange={(e) =>
                  update(parameter.id, { required: e.target.checked })
                }
              />{" "}
              Required
            </label>
            {parameter.dataType === "number" && (
              <label className="tracking-checkbox">
                <input
                  type="checkbox"
                  disabled={fixedSettings?.(parameter)}
                  checked={parameter.showOnDashboard}
                  onChange={(e) =>
                    update(parameter.id, {
                      showOnDashboard: e.target.checked,
                    })
                  }
                />{" "}
                Show total on dashboard
              </label>
            )}
            <button
              type="button"
              className="tracking-remove"
              disabled={locked || parameters.length === 1}
              aria-label={`Remove field ${index + 1}`}
              onClick={() =>
                setParameters((rows) =>
                  rows.filter((p) => p.id !== parameter.id),
                )
              }
            >
              <Trash2 size={14} /> Remove
            </button>
          </div>
          </div>
        </div>
      );
    });
  return (
    <div ref={listRef} className="metric-fields-editor">
      <div className="metric-parameters-heading">
        <h3>Form fields</h3>
        <span>{parameters.length} {parameters.length === 1 ? "field" : "fields"}</span>
      </div>
      <div className="metric-parameter-list">{renderParameters(parameters)}</div>
      {parameters.length >= maxParameters && <p className="tracking-guidance" role="status">Field limit reached. Remove a field before adding another.</p>}
      <Button
        type="button"
        variant="secondary"
        disabled={parameters.length >= maxParameters}
        onClick={() => {
          if (parameters.length >= maxParameters) return;
          const field = { ...newParameter(), required: !defaultFields };
          setParameters(rows => [...rows, field]);
          setExpandedId(field.id);
          setFocusId(field.id);
        }}
      >
        <Plus size={16} /> Add field
      </Button>
    </div>
  );
}
