"use client";
import { DateInput } from "./date-input";
import { SmartSelect } from "./smart-select";
import { useEntryWindow } from "./entry-edit-window";
import { businessDay, timedEntryCollections } from "@/lib/entry-edit-window";
import { useRef, useState } from "react";
import { type FieldErrors, type ResolverResult, useForm, useWatch } from "react-hook-form";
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
import { today, number } from "@/lib/format";
import { displayDate } from "@/lib/format";
import { formatQuantity } from "@/lib/quantity-display";
import { dieselEntryMeterUnit, dieselMeterHistory, dieselMeterReadingLabel, lowerMeterReadingWarning, meterUnitPhrase, previousDieselMeterReading } from "@/lib/diesel-meter";
import type { DieselLog } from "@/lib/models";
import { newId } from "@/lib/id";
import { inventory } from "@/lib/statistics";
import { calculatedDieselAmount, dieselAmount, dieselDisplayRate } from "@/lib/diesel-amount";
import { machineRegisterValue, machineTypeField } from "@/lib/machine-register";
import { fieldValuesChanged } from "@/lib/unsaved-changes";
import { useStore } from "./store";
import { useSiteMachineRecords } from "./use-site-machine-records";
import { Button, Field, Modal, ModalDismiss } from "./ui";
import { PhotoUpload } from "./photo-upload";
import { MaterialStockPreview } from "./material-stock-preview";
import { MaterialEntrySections } from "./material-entry-sections";
import { fields, FormValues, type Config } from "./form-fields";
import { toast } from "sonner";
import { LabourZoneFields } from "./labour-zones";
import { blankLabourZone, labourZoneDrafts, labourZoneTotal, parseLabourZoneDrafts, type LabourZones } from "../../shared/labour-zones";
export function RecordForm<K extends Exclude<Collection, "workItemRateEvents">>({
  collection,
  record,
  projectId,
  companyId,
  onClose,
  onSaved,
  title,
  defaults = {},
  lockedFields = [],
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
}) {
  const { db, saveOperationalRecord } = useStore();
  const machines = useSiteMachineRecords(collection === "diesel" ? projectId : undefined);
  const legacyOnly=useLegacyHistory();
  const window = useEntryWindow(record, timedEntryCollections.includes(collection));
  const [busyCount, setBusyCount] = useState(0);
  const [saveError, setSaveError] = useState("");
  const [initialTrackingValues] = useState<TrackingValues>(() => record && "trackingValues" in record ? record.trackingValues ?? {} : {});
  const [trackingValues, setTrackingValues] = useState(initialTrackingValues);
  const submitting = useRef(false);
  const config = fields[collection] ?? [];
  const configuredMeterUnit = collection === "diesel"
    ? defaultMetricConfiguration(db, projectId, "diesel").parameters.find((field) => field.id === "meterReading")?.unit ?? ""
    : "";
  const compactEntry = ["diesel", "machines", "employees", "labour", "transactions"].includes(collection);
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
  if (collection === "diesel" && record) {
    initial.costPerLitre = dieselDisplayRate(record as DieselLog) ?? "";
    initial.amount = dieselAmount(record as DieselLog) ?? "";
  }
  const [initialZones] = useState(() => record && "count" in record ? labourZoneDrafts(record.labourZones) : [blankLabourZone]);
  const [zones, setZones] = useState(initialZones);
  const [id] = useState(() => record?.id ?? newId());
  const parseZones = () => collection === "labour" && zones.length ? parseLabourZoneDrafts(zones) : undefined;
  function payload(values: FormValues, labourZones?: LabourZones) {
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
    if (labourZones) {
      data.labourZones = labourZones;
      data.count = labourZoneTotal(labourZones);
    }
    if (collection === "projects") {
      const previous = record as Project | undefined;
      Object.assign(data, projectEntryPayload(data, previous), {
        legacyMaterialDefaults: previous ? previous.legacyMaterialDefaults : false,
      });
    }
    if (collection === "diesel") {
      const original = record as DieselLog | undefined;
      const litres = Number(values.litres), rate = Number(values.costPerLitre);
      const calculated = calculatedDieselAmount(litres, rate);
      data.amount = original && litres === original.litres && rate === dieselDisplayRate(original)
        ? original.amount : calculated;
      data.photo = original?.photo ?? "";
      data.billPhoto = original?.billPhoto ?? "";
      data.legacyMissingBill = original?.legacyMissingBill ?? false;
      data.notes = original?.notes ?? "";
      const machineId = String(values.machineId ?? "");
      const machine = db.machines.find((row) => row.projectId === projectId && row.id === machineId);
      data.meterUnit = dieselEntryMeterUnit(machine, configuredMeterUnit, machineId, record as DieselLog | undefined);
    }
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
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: initial,
    resolver: async (values): Promise<ResolverResult<FormValues>> => {
      let labourZones: LabourZones | undefined;
      try {
        labourZones = parseZones();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Check the labour zones.";
        return { values: {}, errors: { labourZones: { type: "validation", message } } };
      }
      const result = schemas[collection].safeParse(payload(values, labourZones));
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
  const formError = errors.labourZones?.message || saveError;
  const values = useWatch({ control });
  const dieselRecord = collection === "diesel" ? record as DieselLog | undefined : undefined;
  const selectedMachineId = String(values.machineId ?? "");
  const selectedMachine = collection === "diesel"
    ? db.machines.find((row) => row.projectId === projectId && row.id === selectedMachineId)
    : undefined;
  const meterUnit = dieselEntryMeterUnit(selectedMachine, configuredMeterUnit, selectedMachineId, dieselRecord);
  const previousMeter = collection === "diesel"
    ? previousDieselMeterReading(dieselMeterHistory(db), projectId, selectedMachineId, String(values.date ?? ""), dieselRecord?.id)
    : undefined;
  const meterWarning = lowerMeterReadingWarning(values.meterReading, meterUnit, previousMeter);
  const calculatedAmount = collection === "diesel" && String(values.costPerLitre ?? "").trim()
    ? calculatedDieselAmount(Number(values.litres), Number(values.costPerLitre))
    : null;
  const material = values.material as MaterialType;
  const materialBalance = collection === "transactions" && material
    ? inventory(db, projectId).find((row) => row.material === material)?.available ?? 0
    : 0;
  const savedMaterial = collection === "transactions" ? record as MaterialTransaction | undefined : undefined;
  const savedMaterialContribution = savedMaterial?.projectId === projectId && savedMaterial.material === material
    ? (savedMaterial.type === "Received" ? 1 : -1) * savedMaterial.quantity
    : 0;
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
        name: collection === "diesel" && key === "machineId"
          ? r.name
          : r.name +
            ("specification" in r && r.specification
              ? ` · ${r.specification}`
              : "") +
            (r.status !== "Active" ? ` · ${r.status}` : ""),
      }));
  };
  const save = handleSubmit(async (values) => {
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
        if (Number(values.quantity) > stock + 1e-6) {
          setError("quantity", { type: "stock", message: `Only ${number(stock)} ${units[material]} currently available.` }, { shouldFocus: true });
          return;
        }
      }
      await saveOperationalRecord(
        collection,
        schemas[collection].parse(payload(values, parseZones())) as RecordFor<K>,
      );
      toast.success(record ? "Changes saved." : "Record added.");
      (onSaved ?? onClose)();
    } catch (e) {
      setSaveError(
        e instanceof Error ? e.message : "Could not save this record.",
      );
    }
  });
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || busyCount > 0) return;
    submitting.current = true;
    try { await save(event); }
    finally { submitting.current = false; }
  }
  const entryNotice = window.messageForDate(String(values.date ?? ""));
  const visibleFields = config.filter((f) => (!f.visible || f.visible(values)) && !lockedFields.includes(f.key));
  const renderField = (f: Config) => {
    const field = (
  <Field
    key={f.key}
    className={compactEntry ? `entry-field-${f.key}` : undefined}
    label={
      f.key === "quantity" && material
        ? `Quantity (${units[material]})`
        : collection === "diesel" && f.key === "meterReading"
          ? dieselMeterReadingLabel(f.label, meterUnit)
          : collection === "transactions" && f.optional && ["supplier", "reference", "notes"].includes(f.key)
            ? `${f.label} (optional)`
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
          setValue(f.key, v, { shouldDirty: true, shouldValidate: true })
        }
        onBusyChange={(busy) =>
          setBusyCount((n) => n + (busy ? 1 : -1))
        }
      />
    ) : f.type === "date" ? (
      <DateInput required={!f.optional} {...window.dateProps} value={String(values[f.key] ?? "")}
        error={errors[f.key]?.message as string | undefined}
        onChange={day => setValue(f.key, day, { shouldDirty: true, shouldValidate: true })} />
    ) : (
      <input
        aria-invalid={!!errors[f.key]}
        type={f.type ?? "text"}
        step={f.key === "count" ? "1" : "any"}
        min={collection === "diesel" && ["litres", "costPerLitre", "meterReading"].includes(f.key) ? "0" : undefined}
        placeholder={f.key === "quantity" && collection === "transactions" ? "Enter quantity" : f.placeholder ?? (f.type === "number" ? "0" : undefined)}
        {...register(f.key, { valueAsNumber: f.type === "number" })}
      />
    )}
    {collection === "transactions" && f.key === "quantity" && material && units[material] && (
      <MaterialStockPreview
        available={materialBalance}
        draft={values.type === "Consumed" ? values.quantity : undefined}
        savedContribution={savedMaterialContribution}
        unit={units[material]}
      />
    )}
    {collection === "diesel" && f.key === "meterReading" && previousMeter && <>
      <small className="meter-previous">
        Previous: {number(previousMeter.meterReading)}{previousMeter.meterUnit ? ` ${meterUnitPhrase(previousMeter.meterUnit)}` : ""} on {displayDate(previousMeter.date)}.
      </small>
      {meterWarning && <small className="meter-warning" role="status">
        Lower than the previous reading. Check the number or save if the meter was replaced.
      </small>}
    </>}
  </Field>
    );
    return collection === "diesel" && f.key === "machineId" ? <div key={f.key} className="machine-selection-field">
      {field}
      {selectedMachineId && <small className="machine-type-caption" aria-live="polite">
        {machineTypeField.title}: {machineRegisterValue(machines.get(selectedMachineId)?.values, "type")}
      </small>}
    </div> : field;
  };
  const content = (
    <Modal open onClose={onClose} onBeforeClose={() => !submitting.current && busyCount === 0}
      hasUnsavedChanges={isDirty || (collection === "labour" && JSON.stringify(zones) !== JSON.stringify(initialZones)) || fieldValuesChanged(trackingValues, initialTrackingValues)} title={collection === "diesel" ? record ? "Edit diesel" : "Record diesel" : collection === "machines" ? record ? "Edit machine" : "Add machine" : title} description={collection === "diesel" || collection === "machines" ? "* Required" : compactEntry ? "Required fields are marked with an asterisk." : undefined} className={collection === "transactions" ? "compact-entry-modal material-entry-modal" : compactEntry ? `compact-entry-modal${collection === "diesel" || collection === "machines" ? " machinery-entry-modal" : ""}` : undefined}>
      <form className={`record-form${compactEntry ? ` compact-entry-form compact-entry-form--${collection}` : ""}${collection === "diesel" || collection === "machines" ? " machinery-entry-form" : ""}${collection === "transactions" && values.type === "Consumed" ? " compact-entry-form--consumed" : ""}`} onSubmit={submit} noValidate>
        {entryNotice && <p className="hint" role="status">{entryNotice}</p>}
        <fieldset className={`form-fields entry-window-fields${compactEntry ? " compact-entry-fields" : ""}`} disabled={window.locked}>
          {collection === "accounts" && (
            <p className="hint">
              Entry number: {record && "entryNumber" in record ? record.entryNumber : "Assigned automatically when saved"}. Site accounts are entered separately from diesel and material logs; they are not added automatically.
            </p>
          )}
          {collection === "transactions" ? (
            <MaterialEntrySections type={String(values.type ?? "")}
              fields={visibleFields.map((f) => ({ id: f.key, required: !f.optional, node: renderField(f) }))} />
          ) : visibleFields.map(field => collection === "labour" && field.key === "count"
            ? <LabourZoneFields key={field.key} zones={zones} change={setZones} savedCount={record && "count" in record ? Number(record.count) : undefined} />
            : renderField(field))}
          {collection === "diesel" && <div className="machinery-form-result" aria-live="polite">
            <div><strong>Total amount</strong>{calculatedAmount !== null && <small>{formatQuantity(values.litres, 6)} L × ₹{number(Number(values.costPerLitre))}/L</small>}</div>
            <output>{calculatedAmount === null ? "—" : `₹${number(calculatedAmount, 2)}`}</output>
          </div>}
          {metricConfig && <DefaultTrackingFields config={metricConfig} values={trackingValues} onChange={setTrackingValues} isNew={!record}/>}
          {collection === "storeUsage" && (
            <p className="hint">
              Daily usage does not reduce owned inventory.
              {values.storeItemId &&
                ` Owned: ${db.storeItems.find((r) => r.id === values.storeItemId)?.totalQuantity} ${db.storeItems.find((r) => r.id === values.storeItemId)?.unit}.`}
            </p>
          )}
          {formError && (
            <div role="alert" className="error-message">
              {formError}
            </div>
          )}
        </fieldset>
        <div className="form-actions">
          <ModalDismiss><Button type="button" variant="secondary" disabled={isSubmitting || busyCount > 0}>
            Cancel
          </Button></ModalDismiss>
          <Button type="submit" disabled={window.locked || window.isDateLocked(String(values.date ?? "")) || busyCount > 0 || isSubmitting}>
            {isSubmitting ? "Saving…" : record ? "Save changes" : collection === "diesel" ? "Save diesel" : collection === "machines" ? "Save machine" : "Save record"}
          </Button>
        </div>
      </form>
    </Modal>
  );
  return metricConfig?<TrackingDefinitionProvider config={metricConfig}>{content}</TrackingDefinitionProvider>:content;
}
