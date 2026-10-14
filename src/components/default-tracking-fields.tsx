"use client";
import type { DefaultMetricOverride } from "@/lib/tracking-workspace";
import {
  defaultExtraParameters,
  type TrackingValues,
} from "@/lib/default-tracking";
import { Field } from "./ui";
export function DefaultTrackingFields({
  config,
  values,
  onChange,
  isNew,
  prefix = "",
}: {
  config: DefaultMetricOverride;
  values: TrackingValues;
  onChange: (values: TrackingValues) => void;
  isNew: boolean;
  prefix?: string;
}) {
  return (
    <>
      {defaultExtraParameters(config).map((p) => (
        <Field
          literalLabel
          key={p.id}
          label={`${prefix}${p.name}${p.unit ? ` (${p.unit})` : ""}`}
          required={isNew && p.required}
        >
          {p.dataType === "yes_no" ? (
            <select
              value={values[p.id] ?? ""}
              onChange={(e) => onChange({ ...values, [p.id]: e.target.value })}
            >
              <option value="">Not recorded</option>
              <option>Yes</option>
              <option>No</option>
            </select>
          ) : (
            <input
              type={
                p.dataType === "number"
                  ? "number"
                  : p.dataType === "date"
                    ? "date"
                    : "text"
              }
              step={p.dataType === "number" ? "any" : undefined}
              maxLength={2000}
              value={values[p.id] ?? ""}
              onChange={(e) => onChange({ ...values, [p.id]: e.target.value })}
            />
          )}
        </Field>
      ))}
    </>
  );
}
