"use client";
import { SmartSelect } from "./smart-select";
import { useEntryWindow } from "./entry-edit-window";
import { businessDay, timedEntryCollections } from "@/lib/entry-edit-window";
import { useState } from "react";
import { FieldErrors, useForm, useWatch } from "react-hook-form";
import {
  Collection,
  RecordFor,
  schemas,
  units,
  MaterialType,
  MaterialTransaction,
  Project,
} from "@/lib/models";
import { projectEntryPayload } from "@/lib/project-entry";
import { recordDefinition } from "@/lib/versioned-tracking";
import { TrackingDefinitionProvider, useLegacyHistory } from "./tracking-display";
import { materialEntryPayload } from "@/lib/material-entry";
import { defaultMetricConfiguration, defaultMetricForRecord, validateDefaultValues, type TrackingValues } from "@/lib/default-tracking";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { today, money, number } from "@/lib/format";
import { newId } from "@/lib/id";
import { inventory } from "@/lib/statistics";
import { useStore } from "./store";
import { Button, Field, Modal, ModalDismiss } from "./ui";
import { PhotoUpload } from "./photo-upload";
import { fields, FormValues } from "./form-fields";
import { toast } from "sonner";
export function RecordForm<K extends Collection>({
  collection,
  record,
  projectId,
  companyId,
  onClose,
  onSaved,
  title,
  defaults = {},
  lockedFields = [],
  compactLayout = false,
}: {
  collection: K;
  record?: RecordFor<K>;
  projectId: string;
  companyId: string;
  onClose: () => void;
  onSaved?: () => void;
  title: string;
  defaults?: FormValues;
  lockedFields?: string[];
  compactLayout?: boolean;
}) {
  const { db, saveOperationalRecord } = useStore();
  const legacyOnly=useLegacyHistory();
  const window = useEntryWindow(record, timedEntryCollections.includes(collection));
  const [busyCount, setBusyCount] = useState(0);
  const [saveError, setSaveError] = useState("");
  const [trackingValues,setTrackingValues]=useState<TrackingValues>(record && "trackingValues" in record ? record.trackingValues ?? {} : {});
  const config = fields[collection] ?? [];
  const compactEntry = ["diesel", "machines", "employees", "labour", "transactions"].includes(collection) || (collection === "accounts" && compactLayout);
  const initial: FormValues = {};
  for (const f of config)
    initial[f.key] =
      f.type === "date" && !f.optional
        ? (window.employee ? businessDay() : today())
        : f.type === "select" && !f.optional
          ? (f.options?.[0] ?? "")
          : "";
  if (collection === "storeItems") initial.unit = "Nos";
  Object.assign(initial, defaults);
  if (record)
    for (const [key, value] of Object.entries(record))
      if (typeof value === "string" || typeof value === "number")
        initial[key] = value;
  const [id] = useState(() => record?.id ?? newId());
  function payload(values: FormValues) {
    const stamp = new Date().toISOString();
    const data: Record<string, unknown> = {
      ...values,
      id,
      createdAt: record?.createdAt ?? stamp,
      updatedAt: stamp,
      projectId,
      companyId,
      ...(defaultMetricForRecord(collection,values)?{trackingValues}:{}),
    };
    if (collection === "projects")
      Object.assign(data, projectEntryPayload(data, record as Project | undefined));
    if (collection === "diesel") data.legacyMissingBill = false;
    if (collection === "transactions") {
      Object.assign(
        data,
        materialEntryPayload(data, record as MaterialTransaction | undefined),
      );
    }
    if (collection === "storeUsage" && data.used === "No") {
      data.quantity = null;
      data.team = "";
      data.workArea = "";
    }
    if (collection === "accounts")
      data.entryNumber =
        record && "entryNumber" in record ? record.entryNumber : "AUTO";
    if (collection === "issues" && data.status !== "Resolved") {
      data.resolvedDate = "";
    }
    return data;
  }
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: initial,
    resolver: async (values) => {
      const result = schemas[collection].safeParse(payload(values));
      if (result.success) return { values, errors: {} };
      const errs: FieldErrors<FormValues> = {};
      for (const issue of result.error.issues)
        errs[String(issue.path[0])] = {
          type: "validation",
          message: issue.message,
        };
      return { values: {}, errors: errs };
    },
  });
  const values = useWatch({ control });
  const material = values.material as MaterialType;
  const metricId=defaultMetricForRecord(collection,values);
  const metricConfig=metricId?recordDefinition(record??{},defaultMetricConfiguration(db,projectId,metricId)):undefined;
  const choices = (key: string) => {
    const source =
      key === "machineId"
        ? db.machines
        : key === "storeItemId"
          ? db.storeItems
          : key === "activityId"
            ? db.workActivities
            : key === "categoryId"
              ? db.accountCategories
              : [];
    return source
      .filter(
        (r) =>
          r.projectId === projectId &&
          (collection === "issues" ||
            r.status === "Active" ||
            r.id === values[key]),
      )
      .map((r) => ({
        id: r.id,
        name:
          r.name +
          ("specification" in r && r.specification
            ? ` · ${r.specification}`
            : "") +
          (r.status !== "Active" ? ` · ${r.status}` : ""),
      }));
  };
  const submit = handleSubmit(async (values) => {
    try {
      setSaveError("");
      window.check(String(values.date ?? ""));
      if(legacyOnly&&!record)throw new Error("Use the current configuration form for new entries.");
      if(metricConfig)validateDefaultValues(metricConfig,trackingValues,!record);
      if (collection === "transactions" && values.type === "Consumed") {
        const stock =
          inventory(
            {
              ...db,
              transactions: db.transactions.filter((r) => r.id !== record?.id),
            },
            projectId,
          ).find((r) => r.material === values.material)?.available ?? 0;
        if (Number(values.quantity) > stock + 1e-6)
          throw new Error(
            `Only ${number(stock)} ${units[material]} currently available.`,
          );
      }
      await saveOperationalRecord(
        collection,
        schemas[collection].parse(payload(values)) as RecordFor<K>,
      );
      toast.success(record ? "Changes saved." : "Record added.");
      onClose();
      onSaved?.();
    } catch (e) {
      setSaveError(
        e instanceof Error ? e.message : "Could not save this record.",
      );
    }
  });
  const entryNotice = window.messageForDate(String(values.date ?? ""));
  const content = (
    <Modal open onClose={onClose} title={title} description={compactEntry ? "Required fields are marked with an asterisk." : undefined} className={compactEntry ? "compact-entry-modal" : undefined}>
      <form className={`record-form${compactEntry ? ` compact-entry-form compact-entry-form--${collection}` : ""}${collection === "transactions" && values.type === "Consumed" ? " compact-entry-form--consumed" : ""}`} onSubmit={submit} noValidate>
        {entryNotice && <p className="hint" role="status">{entryNotice}</p>}
        <fieldset className={`form-fields entry-window-fields${compactEntry ? " compact-entry-fields" : ""}`} disabled={window.locked}>
          {collection === "accounts" && (
            <p className="hint">
              {compactEntry ? <>
                Entry number {record && "entryNumber" in record ? record.entryNumber : "assigned on save"}. Expenses are entered separately from diesel and material logs.
              </> : <>
                Entry number: {record && "entryNumber" in record ? record.entryNumber : "Assigned automatically when saved"}. Site accounts are entered separately from diesel and material logs; they are not added automatically.
              </>}
            </p>
          )}
          {record &&
            "legacyMissingBill" in record &&
            record.legacyMissingBill && (
              <p className="info-note">
                This older record has a missing bill. Complete the required
                field before saving changes.
              </p>
            )}
          {config
            .filter(
              (f) =>
                (!f.visible || f.visible(values)) &&
                !lockedFields.includes(f.key),
            )
            .map((f) => (
              <Field
                key={f.key}
                className={compactEntry ? `entry-field-${f.key}` : undefined}
                label={
                  f.key === "quantity" && material
                    ? `Quantity (${units[material]})`
                    : f.label
                }
                required={!f.optional}
                error={errors[f.key]?.message as string | undefined}
              >
                {f.type === "select" ? (
                  <SmartSelect
                    aria-invalid={!!errors[f.key]}
                    {...register(f.key, {
                      onChange: (e) => {
                        if (f.key === "activityId") {
                          const activity = db.workActivities.find(
                            (r) => r.id === e.target.value,
                          );
                          setValue("unit", activity?.defaultUnit ?? "");
                        }
                      },
                    })}
                  >
                    <option value="" disabled={!f.optional}>
                      {f.optional ? "None" : `Select ${f.label.toLowerCase()}`}
                    </option>
                    {f.options
                      ? f.options.map((o) => <option key={o}>{o}</option>)
                      : choices(f.key).map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                  </SmartSelect>
                ) : f.type === "textarea" ? (
                  <textarea
                    aria-invalid={!!errors[f.key]}
                    {...register(f.key)}
                    rows={compactEntry ? 2 : 3}
                    placeholder={
                      f.optional ? "Optional details…" : "Describe briefly…"
                    }
                  />
                ) : f.type === "photo" ? (
                  <PhotoUpload
                    label={f.label}
                    value={String(values[f.key] ?? "")}
                    optional={f.optional}
                    onChange={(v) =>
                      setValue(f.key, v, { shouldValidate: true })
                    }
                    onBusyChange={(busy) =>
                      setBusyCount((n) => n + (busy ? 1 : -1))
                    }
                  />
                ) : (
                  <input
                    aria-invalid={!!errors[f.key]}
                    type={f.type ?? "text"}
                    {...(f.key === "date" ? window.dateProps : {})}
                    step={f.key === "count" ? "1" : "any"}
                    placeholder={
                      f.placeholder ?? (f.type === "number" ? "0" : undefined)
                    }
                    {...register(f.key, { valueAsNumber: f.type === "number" })}
                  />
                )}
              </Field>
            ))}
          {metricConfig && <DefaultTrackingFields config={metricConfig} values={trackingValues} onChange={setTrackingValues} isNew={!record}/>}
          {collection === "diesel" && (
            <div className="calculation">
              <span>
                {number(Number(values.litres) || 0)} L ×{" "}
                {money(Number(values.costPerLitre) || 0)}/L
              </span>
              <strong>
                {money(
                  (Number(values.litres) || 0) *
                    (Number(values.costPerLitre) || 0),
                )}
              </strong>
              <small>Total diesel cost · calculated automatically</small>
            </div>
          )}
          {collection === "transactions" && material && (
            <p className="hint">
              Available stock:{" "}
              {number(
                inventory(db, projectId).find((r) => r.material === material)
                  ?.available ?? 0,
              )}{" "}
              {units[material]}. Calculated from all transactions.
            </p>
          )}
          {collection === "storeUsage" && (
            <p className="hint">
              Daily usage does not reduce owned inventory.
              {values.storeItemId &&
                ` Owned: ${db.storeItems.find((r) => r.id === values.storeItemId)?.totalQuantity} ${db.storeItems.find((r) => r.id === values.storeItemId)?.unit}.`}
            </p>
          )}
          {saveError && (
            <div role="alert" className="error-message">
              {saveError}
            </div>
          )}
        </fieldset>
        <div className="form-actions">
          <ModalDismiss><Button type="button" variant="secondary">
            Cancel
          </Button></ModalDismiss>
          <Button type="submit" disabled={window.locked || window.isDateLocked(String(values.date ?? "")) || busyCount > 0 || isSubmitting}>
            {isSubmitting ? "Saving…" : record ? "Save changes" : "Save record"}
          </Button>
        </div>
      </form>
    </Modal>
  );
  return metricConfig?<TrackingDefinitionProvider config={metricConfig}>{content}</TrackingDefinitionProvider>:content;
}
