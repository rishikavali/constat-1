"use client";
import { SmartSelect } from "./smart-select";
import { Plus, Trash2, ArrowUp, ArrowDown } from "lucide-react";
import {
  customTrackingDataTypes,
  customTrackingTypeLabels,
  type TrackingParameter,
} from "@/lib/custom-tracking";
import { newId } from "@/lib/id";
import { Button, Field } from "./ui";
import type { Dispatch, SetStateAction } from "react";
import type { LinkedSource } from "@/lib/linked-metric";
export const newParameter = (): TrackingParameter => ({
  id: newId(),
  name: "",
  dataType: "number",
  unit: "",
  required: true,
  showOnDashboard: false,
});
export function MetricParametersEditor({
  parameters,
  setParameters,
  lockedReason,
  fixedSettings,
  guidance,
  maxParameters = 20,
  defaultFields = false,
  reorderable = false,
  linkSources,
}: {
  parameters: TrackingParameter[];
  setParameters: Dispatch<SetStateAction<TrackingParameter[]>>;
  lockedReason?: (parameter: TrackingParameter) => string | undefined;
  fixedSettings?: (parameter: TrackingParameter) => boolean;
  guidance?: string;
  maxParameters?: number;
  defaultFields?: boolean;
  reorderable?: boolean;
  linkSources?: LinkedSource[];
}) {
  const update = (id: string, changes: Partial<TrackingParameter>) =>
    setParameters((rows) =>
      rows.map((row) => (row.id === id ? { ...row, ...changes } : row)),
    );
  const renderParameters = (rows: TrackingParameter[]) =>
    rows.map((parameter) => {
      const index = parameters.findIndex((p) => p.id === parameter.id);
      const locked = !!lockedReason?.(parameter);
      return (
        <fieldset className="metric-parameter" key={parameter.id}>
          <legend>Field {index + 1}</legend>
          {lockedReason?.(parameter) && (
            <p className="tracking-guidance">{lockedReason(parameter)}</p>
          )}
          <div className="form-grid">
            <Field label="Field name" required>
              <input
                required
                maxLength={200}
                value={parameter.name}
                onChange={(e) => update(parameter.id, { name: e.target.value })}
              />
            </Field>
            <Field label="Type" required>
              <SmartSelect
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
                <SmartSelect required disabled={locked} value={parameter.sourceMetricId ?? ""}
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
                  <input required maxLength={200} aria-label={`Choice ${choiceIndex + 1}`} placeholder={`Choice ${choiceIndex + 1}`}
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
        </fieldset>
      );
    });
  return (
    <>
      <div className="metric-parameters-heading">
        <h3>Fields</h3>
        <span>
          {parameters.length} / {maxParameters}
        </span>
      </div>
      {guidance && <p className="tracking-guidance">{guidance}</p>}
      <p className="tracking-guidance" role="status">
        Up to {maxParameters} fields per metric.
        {parameters.length >= maxParameters &&
          " Remove a field before adding another."}
      </p>
      {defaultFields ? (
        <>
          <details className="tracking-removed metric-core-fields">
            <summary>
              Existing fields (
              {parameters.filter((p) => fixedSettings?.(p)).length})
            </summary>
            {renderParameters(parameters.filter((p) => fixedSettings?.(p)))}
          </details>
          {renderParameters(parameters.filter((p) => !fixedSettings?.(p)))}
        </>
      ) : (
        renderParameters(parameters)
      )}
      <Button
        type="button"
        variant="secondary"
        disabled={parameters.length >= maxParameters}
        onClick={() =>
          setParameters((rows) =>
            rows.length >= maxParameters
              ? rows
              : [...rows, { ...newParameter(), required: !defaultFields }],
          )
        }
      >
        <Plus size={16} /> Add field
      </Button>
    </>
  );
}
