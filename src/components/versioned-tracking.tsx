"use client";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { businessDay } from "@/lib/entry-edit-window";
import { dailyExpensesScope } from "@/lib/expense-register";
import { labourRegisterColumns } from "./records";
import { LabourZoneDetails, LabourZoneFields } from "./labour-zones";
import { blankLabourZone, labourZoneDrafts, labourZoneTotal, parseLabourZoneDrafts } from "../../shared/labour-zones";
import { machineRegisterColumns, machineTypeColumn } from "./machine-register-columns";
import { machineRegisterValue, machineTypeField } from "@/lib/machine-register";
import { useSiteMachineRecords } from "./use-site-machine-records";
import { FieldValidationError } from "@/lib/schema-fields";
import { fieldValuesChanged } from "@/lib/unsaved-changes";
import { useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { replaceRegisterQuery, useRegisterNavigation } from "./register-navigation";
import { toast } from "sonner";
import {
  defaultMetricConfiguration,
  type DefaultMetricId,
  type TrackingValues,
} from "@/lib/default-tracking";
import {
  compatibleDailyLabour,
  usesDailyLabourCount,
  recordedMaterialStock,
  usesVersionedTracking,
  effectiveEntryParameters,
  versionedEntryPayload,
  legacyMetricRecords,
  recordDefinition,
  projectVersionedEntries,
  trackingConsequences,
  validateVersionedValues,
  type VersionedTrackingEntry,
} from "@/lib/versioned-tracking";
import { newId } from "@/lib/id";
import { displayDate, inRange, money } from "@/lib/format";
import { formatQuantity } from "@/lib/quantity-display";
import { canWrite } from "@/lib/permissions";
import { defaultTrackingCatalog } from "@/lib/default-tracking";
import type { Collection, EmployeeType } from "@/lib/models";
import { useStore } from "./store";
import { Badge, Button, focusInvalidField, Modal, ModalDismiss, SearchInput, Table } from "./ui";
import { relationName } from "./operation-config";
import { RecordViewActions } from "./record-view-actions";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useReportEntryLink } from "./report-entry-link";
import { reportLinkedDate } from "@/lib/daily-report-navigation";
import { RecordAttachment } from "./record-attachment";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { MaterialStockPreview } from "./material-stock-preview";
import { MaterialRecordDetails } from "./material-record-details";
import { dieselMeterHistory, dieselMeterReadingLabel, explicitDieselMeterUnit, lowerMeterReadingWarning, meterUnitPhrase, previousDieselMeterReading } from "@/lib/diesel-meter";
import { calculatedDieselAmount, recordedDieselAmounts } from "@/lib/diesel-amount";
import { number } from "@/lib/format";
import {
  defaultTrackingValue,
  LegacyHistoryProvider,
  TrackingDefinitionProvider,
} from "./tracking-display";

const compactTrackingIds = new Set<DefaultMetricId>([
  "machinery", "employees", "non-technical-employees", "labour",
  "steel", "cement", "fine-aggregate", "coarse-aggregate",
]);
const datedTrackingIds = new Set<DefaultMetricId>([
  "labour", "steel", "cement", "fine-aggregate", "coarse-aggregate", "diesel", "attendance", "accounts", "issues", "work",
]);
const isMaterialMetric = (id: DefaultMetricId) => defaultTrackingCatalog[id].collection === "transactions";

export function VersionedTrackingPage({
  id,
  projectId,
  legacy,
}: {
  id: DefaultMetricId;
  projectId: string;
  legacy: React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const request = useReportEntryLink(projectId);
  const linkedWindow = useEntryWindow(undefined, id === "labour" && !!request.date);
  const machineIdFilter = id === "diesel" ? searchParams.get("machineId") : null;
  const removeMachineFilter = () => replaceRegisterQuery(params => params.delete("machineId"));
  const detailParam = id === "issues" ? "issue" : id === "accounts" ? "expense" : "entry";
  const { search, setSearch, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId, detailParam);
  const { db, role, readOnly, trackingMetricIds } = useStore(),
    config = defaultMetricConfiguration(db, projectId, id);
  const machines = useSiteMachineRecords(id === "diesel" ? projectId : undefined);
  const machineFor = (entry: VersionedTrackingEntry) => machines.get(entry.values.machineId)?.values;
  const entries = db.defaultTrackingEntries.filter(
    (r) => r.projectId === projectId && r.metricId === id,
  );
  const old = legacyMetricRecords(db, projectId, id),
    baseline = recordDefinition(
      old[0] ?? {},
      db.trackingWorkspaces
        .find((w) => w.projectId === projectId)
        ?.defaultMetricVersions?.find((v) => v.id === id && v.version === 1) ??
        config,
    );
  const [editing, setEditing] = useState<VersionedTrackingEntry | "new" | null>(null);
  const { from, to, outsideBoundary, minimumDate } = useReportingPeriod();
  const labourViewDate = id === "labour" ? searchParams.get("viewDate") : null;
  const closeRecord = labourViewDate ? () => replaceRegisterQuery(params => params.delete("viewDate")) : closeDetail;
  const oldRecord = old.some(record => detailId ? record.id === detailId :
    labourViewDate && "date" in record && record.date === labourViewDate);
  const compactTarget = compactTrackingIds.has(id);
  const dated = datedTrackingIds.has(id);
  const view = entries.find(entry => (detailId ? entry.id === detailId : labourViewDate === entry.date && compatibleDailyLabour(entry)) && (!dated || !minimumDate || entry.date >= minimumDate));
  const workforceRegister = id === "labour";
  const workforceTableStyle = workforceRegister ? " work-value-table workforce-register-table labour-register-table" : "";
  const machineryTableStyle = id === "machinery" ? " machinery-records-table machinery-register-table work-value-table versioned-machinery-table"
    : id === "diesel" ? " diesel-record-table machinery-register-table work-value-table versioned-machinery-table" : "";
  const periodEntries = entries.filter(entry => !dated || inRange(entry.date, from, to));
  const visibleEntries = periodEntries
    .filter(entry => !machineIdFilter || entry.values.machineId === machineIdFilter)
    .filter(entry => !search || [entry.date, displayDate(entry.date), ...Object.values(entry.values),
      machineFor(entry)?.name, machineFor(entry)?.type]
      .some(value => value?.toLowerCase().includes(search.trim().toLowerCase())))
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  // The day sheet and individual view combine standard and configured marks.
  if (id === "attendance" && (searchParams.get("employeeId") || searchParams.get("viewDate"))) return legacy;
  if (oldRecord && (detailParam !== "entry" || labourViewDate)) return legacy;
  if (!usesVersionedTracking(db, projectId, id)) return legacy;
  const writable = !readOnly && canWrite(
    role,
    defaultTrackingCatalog[id].collection as Collection,
  ) && (trackingMetricIds === null || trackingMetricIds.includes(id));
  const linkedDate = id === "attendance" || (id === "labour" && !linkedWindow.isDateLocked(request.date ?? undefined)) ? request.date : null;
  const reportDay = id === "labour" && !request.date ? reportLinkedDate(searchParams, projectId) : null;
  const consequences = trackingConsequences(config);
  const stock = isMaterialMetric(id) ? recordedMaterialStock(db, projectId, id) : [];
  const addLabel = id === "labour" ? "Record labour count" : "Add entry";
  const addAction = writable && <Button onClick={() => setEditing("new")}>{addLabel}</Button>;
  const detailDb = view ? projectVersionedEntries(db) : db;
  const detailTitle = view && (isMaterialMetric(id) ? `${view.definition.name} entry`
    : id === "diesel" ? `Diesel entry · ${displayDate(view.date)}`
    : view.values.title || view.values.name || (dated ? `${view.definition.name} · ${displayDate(view.date)}` : view.definition.name));
  const totalDieselCost = id === "diesel" && view ? recordedDieselAmounts(view.values).amount : null;
  const filters = `${id}:${from}:${to}:${search}:${machineIdFilter}`;
  const viewLabel = (entry: VersionedTrackingEntry) => `View ${entry.values.name || `${entry.definition.name} on ${displayDate(entry.date)}`}`;
  return (
    <div className={workforceRegister ? "workforce-register" : undefined}>
      <RegisterHeader title={config.name} description={config.description} dateControl={dated ? undefined : null} />
      {id === "accounts" && <p className="hint">{dailyExpensesScope}</p>}
      <RegisterToolbar action={addAction} search={<SearchInput value={search} onChange={setSearch} placeholder="Search records…" />} />
      {machineIdFilter && <div className="machinery-register-filter">
        <span>Machine: <strong>{machines.get(machineIdFilter)?.values.name ||
          (entries.some(row => row.values.machineId === machineIdFilter) ? "Historical machine" : "Unavailable machine")}</strong></span>
        <button className="text-link" type="button" onClick={removeMachineFilter}>Clear filter</button>
      </div>}
      {detailId && !view && !oldRecord && <p className="info-note" role="status">
        This record is unavailable. <button className="text-link" type="button" onClick={closeDetail}>Dismiss</button>
      </p>}
      {compactTarget && dated && from && to && from > to && <p className="error-message">{outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}</p>}
      <Table
        key={filters}
        className={`tracking-record-table${isMaterialMetric(id) ? " material-record-table" : ""}${machineryTableStyle}${workforceTableStyle}`}
        rows={visibleEntries}
        rowView={{ label: viewLabel, open: entry => openDetail(entry.id) }}
        showAdditionalFields={false}
        recordList={{ totalCount: viewableRecordCount(entries, minimumDate), periodCount: periodEntries.length,
          history: { scope, filters }, onClear: () => { setSearch(""); if (machineIdFilter) removeMachineFilter(); },
          onChangePeriod: dated ? openReportingPeriodSelector : undefined }}
        action={addAction}
        empty={dated ? "No entries in this period." : "No entries in this configuration yet."}
        columns={isMaterialMetric(id) ? [
          { title: "Date", render: (entry) => displayDate(entry.date) },
          { title: "Type", render: (entry) => entry.values.type || "—" },
          { title: "Quantity", className: "numeric-column", render: (entry) =>
            entry.values.quantity?.trim() ? <strong>{number(Number(entry.values.quantity))}</strong> : "—" },
          { title: "Unit", className: "work-unit", render: (entry) => entry.definition.parameters.find((field) => field.id === "quantity")?.unit || "—" },
        ] : id === "machinery" ? machineRegisterColumns((entry: VersionedTrackingEntry) => entry.values)
          : id === "labour" ? labourRegisterColumns((entry: VersionedTrackingEntry) => ({
            date: entry.date,
            count: compatibleDailyLabour(entry) ? Number(entry.values.count) : undefined,
            notes: entry.values.notes,
          })) : id === "diesel" ? [
            { title: "Date", className: "machine-date-column", render: entry => displayDate(entry.date) },
            { title: "Machine", className: "machine-name-column", render: entry => machineFor(entry)?.name || "Historical machine" },
            machineTypeColumn(machineFor),
            { title: "Quantity", className: "numeric-column", render: entry => {
              const { quantity } = recordedDieselAmounts(entry.values);
              const unit = entry.definition.parameters.find(field => field.id === "litres")?.unit;
              return quantity === null ? "—" : <span className="machinery-register-measure">
                <strong>{formatQuantity(entry.values.litres)}</strong><span className="work-unit">{unit}</span></span>;
            } },
            { title: "Amount", className: "numeric-column", render: entry => {
              const { amount } = recordedDieselAmounts(entry.values);
              return amount === null ? "—" : <strong>{money(amount)}</strong>;
            } },
          ] : [
            ...(dated ? [{ title: "Date", render: (entry: VersionedTrackingEntry) => displayDate(entry.date) }] : []),
            { title: "Recorded values", render: (entry: VersionedTrackingEntry) => <div className="compact-versioned-values">
              {entry.definition.parameters.map(field => <div key={field.id}>
                <span className="table-secondary">{field.name}: </span>
                {field.id === "status" && entry.values[field.id] ? <Badge>{entry.values[field.id]}</Badge>
                    : defaultTrackingValue(entry.values[field.id], field.dataType, field.unit)}
              </div>)}
            </div> },
          ]}
      />
      <p className="hint">
        Each entry retains the fields and units used when it was created.
      </p>
      {consequences.length > 0 && (
        <details className="tracking-removed">
          <summary>Calculations and workflows</summary>
          <ul>
            {consequences.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </details>
      )}
      {stock.length > 0 &&
        config.parameters.some(
          (p) => p.id === "quantity" && p.dataType === "number",
        ) &&
        config.parameters.some(
          (p) => p.id === "type" && p.dataType === "text",
        ) && (
          <div className={compactTarget ? "panel compact-versioned-stock register-stock-summary" : "panel"}>
            <h2>Stock by recorded unit</h2>
            <p className="hint">
              All dates. Units remain separate; no conversion is applied.
            </p>
            {stock.map((row) => (
              <p key={row.unit}>
                <strong>
                  {row.available.toLocaleString("en-IN")}{" "}
                  {row.unit || "(no unit)"}
                </strong>{" "}
                available · {row.received.toLocaleString("en-IN")} received ·{" "}
                {row.consumed.toLocaleString("en-IN")} consumed
              </p>
            ))}
          </div>
        )}
      <details className="tracking-removed" open={reportDay && old.some(row => "date" in row && row.date === reportDay) ? true : undefined}>
        <summary>
          Original workflow and historical records ({old.length})
        </summary>
        <p className="hint">
          Earlier records retain their original structure and calculations. Use
          Add entry above for the current configuration.
        </p>
        <LegacyHistoryProvider>
          <TrackingDefinitionProvider config={baseline}>
            {legacy}
          </TrackingDefinitionProvider>
        </LegacyHistoryProvider>
      </details>
      {writable && (editing || linkedDate) && (
        <VersionedEntryForm
          key={editing && editing !== "new" ? editing.id : "new"}
          id={id}
          projectId={projectId}
          record={editing && editing !== "new" ? editing : undefined}
          initialDate={linkedDate ?? undefined}
          onSaved={id === "labour" && linkedDate ? request.returnToDashboard : undefined}
          onClose={() => { setEditing(null); request.dismiss(); }}
        />
      )}
      {view && (
        <Modal
          open
          title={detailTitle || view.definition.name}
          description={null}
          className={isMaterialMetric(id) ? "material-detail-modal" : undefined}
          onClose={closeRecord}
        >
          {isMaterialMetric(id) ? <MaterialRecordDetails
            date={view.values.date || view.date}
            type={view.values.type ?? ""}
            quantity={view.values.quantity ?? ""}
            unit={view.definition.parameters.find((field) => field.id === "quantity")?.unit ?? ""}
            supplier={view.values.supplier}
            reference={view.values.reference}
            notes={view.values.notes}
            additional={view.definition.parameters.filter((field) => !["date", "type", "quantity", "supplier", "reference", "notes"].includes(field.id) && view.values[field.id]?.trim()).map((field) => ({
              label: field.name,
              value: defaultTrackingValue(view.values[field.id], field.dataType, field.unit ?? ""),
            }))}
          /> : <dl className="details">
            {id === "diesel" && <>
              <div><dt>Machine</dt><dd><strong>{machineFor(view)?.name || "Historical machine"}</strong></dd></div>
              <div><dt>{machineTypeField.title}</dt><dd>{machineRegisterValue(machineFor(view), "type")}</dd></div>
            </>}
            {id === "machinery" && <div><dt>{machineTypeField.title}</dt><dd>{machineRegisterValue(view.values, "type")}</dd></div>}
            {totalDieselCost !== null && <div><dt>Total cost</dt><dd>{money(totalDieselCost)}</dd></div>}
            {id === "labour" && compatibleDailyLabour(view) && <LabourZoneDetails count={Number(view.values.count)} zones={view.labourZones} />}
            {view.definition.parameters.filter(p => !(id === "issues" && p.id === "severity") && !(p.id === "count" && compatibleDailyLabour(view))
              && !(id === "diesel" && p.id === "machineId") && !(id === "machinery" && p.id === "type")).map(p => {
              const value = view.values[p.id];
              const attachment = (id === "diesel" && ["photo", "billPhoto"].includes(p.id)) ||
                (["accounts", "issues"].includes(id) && p.id === "photo");
              if (attachment && !value) return null;
              const related = ["machineId", "employeeId", "storeItemId", "activityId", "categoryId"].includes(p.id);
              const meterUnit = view.meterUnit || explicitDieselMeterUnit(p.unit);
              const savedUnit = id === "diesel" && p.id === "meterReading"
                ? meterUnit === "Hours" ? "h" : meterUnit === "Kilometres" ? "km" : meterUnit
                : p.unit;
              return <div key={p.id}>
                <dt>{p.name}</dt>
                <dd>{attachment ? <RecordAttachment path={value} title={p.name} />
                  : p.id === "status" && value ? <Badge>{value}</Badge>
                  : related ? relationName(detailDb, p.id, value, projectId)
                  : id === "diesel" && p.id === "litres" && p.dataType === "number" && value?.trim()
                    ? `${formatQuantity(value)}${savedUnit ? ` ${savedUnit}` : ""}`
                  : p.dataType === "number" && savedUnit === "₹" && value?.trim() ? money(Number(value))
                  : defaultTrackingValue(value, p.dataType, savedUnit)}</dd>
              </div>;
            })}
          </dl>}
          <RecordViewActions record={view} onClose={closeRecord}
            onEdit={writable ? () => { setEditing(view); closeRecord(); } : undefined} />
        </Modal>
      )}
    </div>
  );
}
export function VersionedEntryForm({
  id,
  projectId,
  record,
  initialDate,
  title,
  employeeType,
  onClose,
  onSaved,
}: {
  id: DefaultMetricId;
  projectId: string;
  record?: VersionedTrackingEntry;
  initialDate?: string;
  title?: string;
  employeeType?: EmployeeType;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const machines = useSiteMachineRecords(id === "diesel" ? projectId : undefined);
  const window = useEntryWindow(record);
  const [definition] = useState(
      () => record?.definition ?? defaultMetricConfiguration(db, projectId, id),
    ),
    [initialValues] = useState<TrackingValues>(() =>
      record?.values ??
        {
          ...Object.fromEntries(
            definition.parameters
              .filter((p) => p.id === "date" && p.dataType === "date")
              .map((p) => [p.id, initialDate ?? businessDay()]),
          ),
          ...(isMaterialMetric(id) && definition.parameters.some((p) => p.id === "type") ? { type: "Received" } : {}),
          ...(employeeType && definition.parameters.some(p => p.id === "employeeType" && p.dataType === "text") ? { employeeType } : {}),
          ...(employeeType && definition.parameters.some(p => p.id === "status" && p.dataType === "text") ? { status: "Active" } : {}),
        },
    ),
    [values, setValues] = useState(initialValues),
    [error, setError] = useState<Error | null>(null),
    [saving, setSaving] = useState(false),
    [busyCount, setBusyCount] = useState(0),
    [entryId] = useState(() => record?.id ?? newId());
  const useZones = id === "labour" && usesDailyLabourCount(definition);
  const [initialZones] = useState(() => record ? labourZoneDrafts(record.labourZones) : [blankLabourZone]);
  const [zones, setZones] = useState(initialZones);
  const submitting = useRef(false);
  const workDate = definition.parameters.some(p => p.id === "date" && p.dataType === "date") && values.date
    ? values.date : record?.date ?? initialDate ?? businessDay();
  const machineId = values.machineId ?? "";
  const machine = id === "diesel" ? db.machines.find((row) => row.projectId === projectId && row.id === machineId) : undefined;
  const meterReadingField = definition.parameters.find((field) => field.id === "meterReading");
  const configuredMeterUnit = explicitDieselMeterUnit(meterReadingField?.unit);
  const meterUnit = record && record.values.machineId === machineId
    ? record.meterUnit ?? explicitDieselMeterUnit(record.definition.parameters.find((field) => field.id === "meterReading")?.unit)
    : machine?.meterUnit || configuredMeterUnit;
  const previousMeter = id === "diesel"
    ? previousDieselMeterReading(dieselMeterHistory(db), projectId, machineId, workDate, record?.id)
    : undefined;
  const enteredReading = values.meterReading?.trim() ?? "";
  const validReading = /^[-+]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][-+]?[0-9]+)?$/.test(enteredReading);
  const meterWarning = lowerMeterReadingWarning(validReading ? Number(enteredReading) : NaN, meterUnit, previousMeter);
  const dieselTotal = id === "diesel" && values.costPerLitre?.trim()
    ? calculatedDieselAmount(Number(values.litres), Number(values.costPerLitre)) : null;
  const compactTarget = compactTrackingIds.has(id);
  const materialLayout = isMaterialMetric(id);
  const quantityField = materialLayout ? definition.parameters.find((field) => field.id === "quantity" && field.dataType === "number") : undefined;
  const supportsStock = Boolean(quantityField && definition.parameters.some((field) => field.id === "type" && field.dataType === "text"));
  const materialBalance = supportsStock
    ? recordedMaterialStock(db, projectId, id).find((row) => row.unit === quantityField?.unit)?.available ?? 0
    : 0;
  const savedQuantityField = record?.definition.parameters.find((field) => field.id === "quantity" && field.dataType === "number");
  const savedQuantity = Number(record?.values.quantity);
  const savedMaterialContribution = record && savedQuantityField?.unit === quantityField?.unit &&
    record.values.quantity?.trim() && Number.isFinite(savedQuantity) && ["Received", "Consumed"].includes(record.values.type)
    ? (record.values.type === "Received" ? 1 : -1) * savedQuantity
    : 0;
  const afterField = (fieldId: string) => {
    if (id === "diesel" && fieldId === "machineId" && machineId)
      return <small className="machine-type-caption" aria-live="polite">
        {machineTypeField.title}: {machineRegisterValue(machines.get(machineId)?.values, "type")}
      </small>;
    if (fieldId === "quantity" && supportsStock)
      return <MaterialStockPreview
        available={materialBalance}
        draft={values.type === "Consumed" ? values.quantity : undefined}
        savedContribution={savedMaterialContribution}
        unit={quantityField?.unit ?? ""}
        maximum={1e12}
      />;
    if (id === "diesel" && fieldId === "meterReading" && previousMeter)
      return <>
        <small className="meter-previous">Previous: {number(previousMeter.meterReading)}{previousMeter.meterUnit ? ` ${meterUnitPhrase(previousMeter.meterUnit)}` : ""} on {displayDate(previousMeter.date)}.</small>
        {meterWarning && <small className="meter-warning" role="status">Lower than the previous reading. Check the number or save if the meter was replaced.</small>}
      </>;
    return null;
  };
  const entryParameters = effectiveEntryParameters(definition, values).filter(p =>
    (!useZones || p.id !== "count") &&
    (id !== "diesel" || !["photo", "billPhoto", "notes"].includes(p.id)) &&
    !(employeeType && p.id === "employeeType" && p.dataType === "text" && values.employeeType));
  const fieldError = error instanceof FieldValidationError && entryParameters.some(field => field.id === error.fieldId) ? error : undefined;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || busyCount > 0) return;
    const form = event.currentTarget;
    submitting.current = true;
    setSaving(true);
    setError(null);
    try {
      window.check(workDate);
      const labourZones = useZones && zones.length ? parseLabourZoneDrafts(zones) : undefined;
      const nextValues = labourZones ? { ...values, count: String(labourZoneTotal(labourZones)) } : values;
      validateVersionedValues(definition, nextValues);
      const stamp = new Date().toISOString();
      await saveOperationalRecord("defaultTrackingEntries", {
        id: entryId,
        projectId,
        metricId: id,
        meterUnit: id === "diesel" ? meterUnit || undefined : undefined,
        definition,
        values: versionedEntryPayload(definition, nextValues, !record),
        labourZones,
        date: workDate,
        createdAt: record?.createdAt ?? stamp,
        updatedAt: stamp,
      });
      toast.success("Record saved.");
      (onSaved ?? onClose)();
    } catch (e) {
      const failure = e instanceof Error ? e : new Error("Could not save entry.");
      const validation = materialLayout && /^Insufficient stock\b/i.test(failure.message)
        ? new FieldValidationError("quantity", failure.message) : failure;
      setError(validation);
      if (validation instanceof FieldValidationError) focusInvalidField(form);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      onBeforeClose={() => !submitting.current && busyCount === 0}
      hasUnsavedChanges={fieldValuesChanged(values, initialValues) || (useZones && JSON.stringify(zones) !== JSON.stringify(initialZones))}
      title={title ?? (id === "diesel" ? record ? "Edit diesel entry" : "Record diesel" : `${record ? "Edit" : "Add"} ${definition.name}`)}
      description={id === "diesel" || id === "machinery" ? "* Required" : record ? "This record keeps its original fields and units." : "Saved changes apply only to this site."}
      className={materialLayout ? "compact-entry-modal material-entry-modal" : compactTarget ? `compact-entry-modal${id === "diesel" || id === "machinery" ? " machinery-entry-modal" : ""}` : undefined}
    >
      <form className={`record-form${compactTarget ? " compact-entry-form" : ""}${id === "diesel" || id === "machinery" ? ` machinery-entry-form machinery-entry-form--${id}` : ""}${materialLayout ? " compact-entry-form--material" : ""}${materialLayout && values.type === "Consumed" ? " compact-entry-form--consumed" : ""}`} onSubmit={save}>
        <EntryWindowNotice record={record} date={workDate}/>
        <fieldset className={`metric-form-fields form-fields${compactTarget ? " compact-entry-fields" : ""}`} disabled={saving || window.locked}>
          <DefaultTrackingFields
            onBusyChange={(busy) => setBusyCount((n) => n + (busy ? 1 : -1))}
            all
            workDateProps={window.dateProps}
            config={{
              ...definition,
              parameters: entryParameters,
            }}
            values={values}
            onChange={next => { setValues(next); setError(null); }}
            fieldError={fieldError}
            isNew
            materialEntry={materialLayout && supportsStock}
            labelOverrides={id === "diesel"
              ? { litres: "Quantity (L)", costPerLitre: "Rate (₹/L)",
                  ...(meterReadingField ? { meterReading: dieselMeterReadingLabel(meterReadingField.name, meterUnit) } : {}) }
              : materialLayout ? { type: "Transaction type" } : undefined}
            afterField={afterField}
          />
          {useZones && <LabourZoneFields zones={zones} change={setZones} savedCount={Number(record?.values.count ?? 0)} />}
        </fieldset>
        {id === "diesel" && <div className="machinery-form-result" aria-live="polite">
          <div><strong>Total amount</strong>{dieselTotal !== null && <small>{formatQuantity(values.litres)} L × ₹{number(Number(values.costPerLitre))}/L</small>}</div>
          <output>{dieselTotal === null ? "—" : `₹${number(dieselTotal, 2)}`}</output>
        </div>}
        {error && !fieldError && (
          <p role="alert" className="form-error">
            {error.message}
          </p>
        )}
        <div className="form-actions">
          <ModalDismiss><Button
            type="button"
            variant="secondary"
            disabled={saving}
          >
            Cancel
          </Button></ModalDismiss>
          <Button type="submit" disabled={window.locked || window.isDateLocked(workDate) || saving || busyCount > 0}>
            {saving ? "Saving…" : record ? "Save changes" : id === "diesel" ? "Save diesel" : id === "machinery" ? "Save machine" : "Save record"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
