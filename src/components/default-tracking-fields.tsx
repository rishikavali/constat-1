"use client";
import { DateInput } from "./date-input";
import { SmartSelect } from "./smart-select";
import type { DefaultMetricOverride } from "@/lib/tracking-workspace";
import {
  defaultExtraParameters,
  type TrackingValues,
} from "@/lib/default-tracking";
import { PhotoUpload } from "./photo-upload";
import { fields } from "./form-fields";
import {
  defaultTrackingCatalog,
  type DefaultMetricId,
} from "@/lib/default-tracking";
import { useStore } from "./store";
import { projectVersionedEntries } from "@/lib/versioned-tracking";
import { Field } from "./ui";
import { MaterialEntrySections } from "./material-entry-sections";
import type { ReactNode } from "react";
export function DefaultTrackingFields({
  config,
  values,
  onChange,
  isNew,
  prefix = "",
  all = false,
  workDateProps,
  onBusyChange = () => {},
  afterField,
  labelOverrides,
  materialEntry = false,
  fieldError,
}: {
  config: DefaultMetricOverride;
  values: TrackingValues;
  onChange: (values: TrackingValues) => void;
  isNew: boolean;
  prefix?: string;
  all?: boolean;
  workDateProps?: { min?: string; max?: string; readOnly?: boolean };
  onBusyChange?: (busy: boolean) => void;
  afterField?: (id: string) => ReactNode;
  labelOverrides?: Record<string, string>;
  materialEntry?: boolean;
  fieldError?: { fieldId: string; message: string };
}) {
  const store = useStore();
  const db = projectVersionedEntries(store.db);
  const options = (id: string) =>
    fields[
      defaultTrackingCatalog[config.id as DefaultMetricId]
        .collection as keyof typeof fields
    ]?.find((field) => field.key === id)?.options;
  const choices = (id: string) => {
    const rows =
      id === "machineId"
        ? db.machines
        : id === "employeeId"
          ? db.employees
          : id === "activityId"
            ? db.workActivities
            : id === "storeItemId"
              ? db.storeItems
              : id === "categoryId"
                ? db.accountCategories
                : [];
    return rows
      .filter((row) => row.projectId === store.selection.projectId)
      .map((row) => ({ id: row.id, name: row.name }));
  };
  const fieldNodes = (all ? config.parameters : defaultExtraParameters(config)).map((p) => ({
    id: p.id, required: p.required, node: (
        <Field
          literalLabel
          key={p.id}
          className={all ? `entry-field-${p.id}` : undefined}
          label={`${prefix}${labelOverrides?.[p.id] ?? `${p.name}${p.unit ? ` (${p.unit})` : ""}`}${materialEntry && !p.required && ["supplier", "reference", "notes"].includes(p.id) ? " (optional)" : ""}`}
          required={isNew && p.required}
          error={fieldError?.fieldId === p.id ? fieldError.message : undefined}
        >
          {all &&
          config.id === "diesel" &&
          p.dataType === "text" &&
          ["photo", "billPhoto"].includes(p.id) ? (
            <PhotoUpload
              onBusyChange={onBusyChange}
              label={p.name}
              value={values[p.id] ?? ""}
              optional={!p.required}
              onChange={(value) => onChange({ ...values, [p.id]: value })}
            />
          ) : all && p.dataType === "text" && options(p.id) ? (
            <SmartSelect
              required={isNew && p.required}
              value={values[p.id] ?? ""}
              onChange={(e) => onChange({ ...values, [p.id]: e.target.value })}
            >
              <option value="" disabled={materialEntry && p.id === "type"}>
                {materialEntry && p.id === "type" ? "Select transaction type" : "Not recorded"}
              </option>
              {options(p.id)!.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </SmartSelect>
          ) : all &&
            p.dataType === "text" &&
            [
              "machineId",
              "employeeId",
              "activityId",
              "storeItemId",
              "categoryId",
            ].includes(p.id) ? (
            <SmartSelect
              required={isNew && p.required}
              value={values[p.id] ?? ""}
              onChange={(e) => onChange({ ...values, [p.id]: e.target.value })}
            >
              <option value="">Not recorded</option>
              {choices(p.id).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </SmartSelect>
          ) : p.dataType === "yes_no" ? (
            <SmartSelect
              required={isNew && p.required}
              value={values[p.id] ?? ""}
              onChange={(e) => onChange({ ...values, [p.id]: e.target.value })}
            >
              <option value="">Not recorded</option>
              <option>Yes</option>
              <option>No</option>
            </SmartSelect>
          ) : materialEntry && p.id === "notes" ? (
            <textarea
              rows={2}
              maxLength={2000}
              value={values[p.id] ?? ""}
              onChange={(e) => onChange({ ...values, [p.id]: e.target.value })}
            />
          ) : p.dataType === "date" ? (
            <DateInput label={p.name} {...(all && p.id === "date" ? workDateProps : {})} required={isNew && p.required} value={values[p.id] ?? ""}
              onChange={day => onChange({ ...values, [p.id]: day })} />
          ) : (
            <input
              type={p.dataType === "number" ? "number" : "text"}
              step={p.dataType === "number" ? "any" : undefined}
              maxLength={2000}
              placeholder={materialEntry && p.id === "quantity" ? "Enter quantity" : undefined}
              required={isNew && p.required}
              value={values[p.id] ?? ""}
              onChange={(e) => onChange({ ...values, [p.id]: e.target.value })}
            />
          )}
          {afterField?.(p.id)}
        </Field>
      ) }));
  return materialEntry ? <MaterialEntrySections fields={fieldNodes} type={values.type ?? ""} /> : <>{fieldNodes.map((field) => field.node)}</>;
}
