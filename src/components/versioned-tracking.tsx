"use client";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { businessDay } from "@/lib/entry-edit-window";
import { employeeRegisterColumns, labourRegisterColumns, RowActions } from "./records";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  defaultMetricConfiguration,
  type DefaultMetricId,
  type TrackingValues,
} from "@/lib/default-tracking";
import {
  compatibleDailyLabour,
  recordedMaterialStock,
  hasVersionedDependencies,
  effectiveEntryParameters,
  versionedEntryPayload,
  flexibleTemplate,
  legacyMetricRecords,
  recordDefinition,
  trackingConsequences,
  validateVersionedValues,
  type VersionedTrackingEntry,
} from "@/lib/versioned-tracking";
import { newId } from "@/lib/id";
import { displayDate, inRange } from "@/lib/format";
import { canWrite } from "@/lib/permissions";
import { defaultTrackingCatalog } from "@/lib/default-tracking";
import type { Collection } from "@/lib/models";
import { useStore } from "./store";
import { Badge, Button, Modal, ModalDismiss, PageHeading, SearchInput, Table } from "./ui";
import { CompactRecordActions } from "./compact-record-actions";
import { CompactRecordCard } from "./compact-record-card";
import { WorkspaceHeaderControls } from "./overview-header";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { CloudMediaImage } from "./cloud-media";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { MaterialStockPreview } from "./material-stock-preview";
import { MaterialRecordDetails } from "./material-record-details";
import { dieselMeterHistory, dieselMeterReadingLabel, explicitDieselMeterUnit, lowerMeterReadingWarning, meterUnitPhrase, previousDieselMeterReading } from "@/lib/diesel-meter";
import { calculatedDieselAmount } from "@/lib/diesel-amount";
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
  "labour", "steel", "cement", "fine-aggregate", "coarse-aggregate",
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
  const [search, setSearch] = useState("");
  const { db, role, readOnly } = useStore(),
    config = defaultMetricConfiguration(db, projectId, id);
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
  const [editing, setEditing] = useState<VersionedTrackingEntry | "new" | null>(
      null,
    ),
    [view, setView] = useState<VersionedTrackingEntry | null>(null);
  const { from, to, outsideBoundary, minimumDate } = useReportingPeriod();
  const compactTarget = compactTrackingIds.has(id);
  const dated = datedTrackingIds.has(id);
  const employeeRegister = id === "employees" || id === "non-technical-employees";
  const workforceRegister = employeeRegister || id === "labour";
  const workforceTableStyle = workforceRegister ? ` work-value-table workforce-register-table ${employeeRegister ? "employee-register-table" : "labour-register-table"}` : "";
  const machineryTableStyle = id === "machinery" || id === "diesel" ? " work-value-table versioned-machinery-table" : "";
  const periodEntries = entries.filter((entry) => !dated || inRange(entry.date, from, to));
  const visibleEntries = periodEntries
    .filter(entry => !search || Object.values(entry.values).some(value => value.toLowerCase().includes(search.toLowerCase())))
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  // The dedicated attendance view combines standard and configured marks for
  // one employee, including the latest saved update for each date.
  if (id === "attendance" && searchParams.get("employeeId")) return legacy;
  if (
    !flexibleTemplate(config) &&
    !entries.length &&
    !hasVersionedDependencies(db, projectId, id)
  )
    return legacy;
  const writable = !readOnly && canWrite(
    role,
    defaultTrackingCatalog[id].collection as Collection,
  );
  const consequences = trackingConsequences(config);
  const stock = isMaterialMetric(id) ? recordedMaterialStock(db, projectId, id) : [];
  const addLabel = employeeRegister ? "Add employee" : id === "labour" ? "Record labour count" : "Add entry";
  const addAction = writable && <Button onClick={() => setEditing("new")}>{addLabel}</Button>;
  const workforceActions = { title: "Actions", render: (entry: VersionedTrackingEntry) => <CompactRecordActions
    name={entry.values.name || `labour count on ${displayDate(entry.date)}`}
    record={entry} onView={() => setView(entry)} onEdit={writable ? () => setEditing(entry) : undefined} /> };
  return (
    <div className={workforceRegister ? "workforce-register" : undefined}>
      <PageHeading
        title={config.name}
        description={config.description}
        action={compactTarget && dated
          ? <WorkspaceHeaderControls action={addAction} />
          : addAction}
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
          <div className={compactTarget ? "panel compact-versioned-stock" : "panel"}>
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
      {compactTarget && dated && from && to && from > to && <p className="error-message">{outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}</p>}
      {compactTarget ? <>
        <h2 className="compact-versioned-heading">Recorded entries</h2>
        {workforceRegister && <div className="compact-record-controls"><div className="filters compact-record-filters">
          <SearchInput value={search} onChange={setSearch} placeholder={employeeRegister ? `Search ${config.name.toLowerCase()}…` : "Search records…"} />
        </div></div>}
        <Table
          key={`${id}-${from}-${to}-${search}`}
          className={`tracking-record-table${isMaterialMetric(id) ? " material-record-table" : ""}${machineryTableStyle}${workforceTableStyle}`}
          rows={visibleEntries}
          footerOutside={workforceRegister}
          showAdditionalFields={!workforceRegister}
          recordList={{ totalCount: viewableRecordCount(entries, minimumDate), periodCount: periodEntries.length,
            onClear: () => setSearch(""), onChangePeriod: dated ? openReportingPeriodSelector : undefined }}
          action={addAction}
          empty={dated ? "No entries in this period." : "No entries in this configuration yet."}
          columns={isMaterialMetric(id) ? [
            { title: "Date", render: (entry) => displayDate(entry.date) },
            { title: "Type", render: (entry) => entry.values.type ? <Badge className="material-type-badge">{entry.values.type}</Badge> : "—" },
            { title: "Quantity", className: "numeric-column", render: (entry) => entry.values.quantity?.trim() ? number(Number(entry.values.quantity)) : "—" },
            { title: "Unit", render: (entry) => entry.definition.parameters.find((field) => field.id === "quantity")?.unit || "—" },
            { title: "Actions", render: (entry) => <CompactRecordActions name={`${entry.definition.name} ${displayDate(entry.date)}`} record={entry} onView={() => setView(entry)} onEdit={writable ? () => setEditing(entry) : undefined} /> },
          ] : employeeRegister ? [...employeeRegisterColumns((entry: VersionedTrackingEntry) => entry.values), workforceActions]
            : id === "labour" ? [...labourRegisterColumns((entry: VersionedTrackingEntry) => ({
              date: entry.date,
              count: compatibleDailyLabour(entry) ? Number(entry.values.count) : undefined,
              notes: entry.values.notes,
            })), workforceActions]
            : [
            { title: "Date", render: (entry) => displayDate(entry.date) },
            { title: "Recorded values", render: (entry) => <div className="compact-versioned-values">{entry.definition.parameters.map((p) => <div key={p.id}>{p.name}: {p.id === "status" && entry.values[p.id] ? <Badge>{entry.values[p.id]}</Badge> : defaultTrackingValue(entry.values[p.id], p.dataType, p.unit)}</div>)}</div> },
            { title: "Actions", render: (entry) => <CompactRecordActions name={`${entry.definition.name} ${displayDate(entry.date)}`} record={entry} onView={() => setView(entry)} onEdit={writable ? () => setEditing(entry) : undefined} /> },
          ]}
          mobileCard={workforceRegister ? undefined : (entry) => <CompactRecordCard
            title={entry.values.name || entry.definition.name}
            date={displayDate(entry.date)}
            fields={isMaterialMetric(id) ? [
              { label: "Type", value: entry.values.type ? <Badge className="material-type-badge">{entry.values.type}</Badge> : "—" },
              { label: "Quantity", value: entry.values.quantity?.trim() ? number(Number(entry.values.quantity)) : "—" },
              { label: "Unit", value: entry.definition.parameters.find((field) => field.id === "quantity")?.unit || "—" },
            ] : entry.definition.parameters.map((p) => ({
              label: `${p.name}${p.unit ? ` (${p.unit})` : ""}`,
              value: p.id === "status" && entry.values[p.id] ? <Badge>{entry.values[p.id]}</Badge> : defaultTrackingValue(entry.values[p.id], p.dataType, ""),
            }))}
            actions={<CompactRecordActions name={`${entry.definition.name} ${displayDate(entry.date)}`} record={entry} onView={() => setView(entry)} onEdit={writable ? () => setEditing(entry) : undefined} />}
          />}
        />
      </> : <div className="panel">
        <h2>Recorded entries</h2>
        {!entries.length ? (
          <p className="hint">No entries in this configuration yet.</p>
        ) : (
          <div className={`table-scroll${machineryTableStyle}`}>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Recorded values</th>
                  <th className="table-action-column">Actions</th>
                </tr>
              </thead>
              <tbody>
                {entries
                  .toSorted((a, b) => b.date.localeCompare(a.date))
                  .map((entry) => (
                    <tr key={entry.id}>
                      <td>{displayDate(entry.date)}</td>
                      <td>
                        {entry.definition.parameters.map((p) => (
                          <div key={p.id}>
                            {p.name}:{" "}
                            {id === "diesel" &&
                            ["photo", "billPhoto"].includes(p.id) &&
                            p.dataType === "text" &&
                            entry.values[p.id]
                              ? "Photo available"
                              : p.id === "status" && entry.values[p.id] ? <Badge>{entry.values[p.id]}</Badge> : defaultTrackingValue(
                                  entry.values[p.id],
                                  p.dataType,
                                  p.unit,
                                )}
                          </div>
                        ))}
                      </td>
                      <td className="table-action-column">
                        <RowActions record={entry} onView={() => setView(entry)} onEdit={writable ? () => setEditing(entry) : undefined}/>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>}
      <details className="tracking-removed">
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
      {editing && (
        <VersionedEntryForm
          key={editing === "new" ? "new" : editing.id}
          id={id}
          projectId={projectId}
          record={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {view && (
        <Modal
          open
          title={isMaterialMetric(id) ? `${view.definition.name} entry` : view.definition.name}
          description={isMaterialMetric(id) ? "Saved material details." : undefined}
          className={isMaterialMetric(id) ? "material-detail-modal" : undefined}
          onClose={() => setView(null)}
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
            createdAt={view.createdAt}
            updatedAt={view.updatedAt}
          /> : <dl className="details">
            {view.definition.parameters.map((p) => (
              <div key={p.id}>
                <dt>
                  {p.name}
                  {p.unit ? ` (${p.unit})` : ""}
                </dt>
                <dd>
                  {id === "diesel" &&
                  ["photo", "billPhoto"].includes(p.id) &&
                  p.dataType === "text" &&
                  view.values[p.id] ? (
                    <CloudMediaImage
                      path={view.values[p.id]}
                      alt={p.name}
                      className="detail-photo"
                    />
                  ) : (
                    p.id === "status" && view.values[p.id] ? <Badge>{view.values[p.id]}</Badge> : defaultTrackingValue(view.values[p.id], p.dataType, "")
                  )}
                </dd>
              </div>
            ))}
          </dl>}
        </Modal>
      )}
    </div>
  );
}
function VersionedEntryForm({
  id,
  projectId,
  record,
  onClose,
}: {
  id: DefaultMetricId;
  projectId: string;
  record?: VersionedTrackingEntry;
  onClose: () => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const window = useEntryWindow(record);
  const [definition] = useState(
      () => record?.definition ?? defaultMetricConfiguration(db, projectId, id),
    ),
    [values, setValues] = useState<TrackingValues>(
      record?.values ??
        {
          ...Object.fromEntries(
            definition.parameters
              .filter((p) => p.id === "date" && p.dataType === "date")
              .map((p) => [p.id, businessDay()]),
          ),
          ...(isMaterialMetric(id) && definition.parameters.some((p) => p.id === "type") ? { type: "Received" } : {}),
        },
    ),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [busyCount, setBusyCount] = useState(0),
    [entryId] = useState(() => record?.id ?? newId());
  const workDate = definition.parameters.some(p => p.id === "date" && p.dataType === "date") && values.date ? values.date : record?.date ?? businessDay();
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
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      window.check(workDate);
      validateVersionedValues(definition, values);
      const stamp = new Date().toISOString();
      await saveOperationalRecord("defaultTrackingEntries", {
        id: entryId,
        projectId,
        metricId: id,
        meterUnit: id === "diesel" ? meterUnit || undefined : undefined,
        definition,
        values: versionedEntryPayload(definition, values, !record),
        date:
          definition.parameters.some(
            (p) => p.id === "date" && p.dataType === "date",
          ) && values.date
            ? values.date
            : (record?.date ?? businessDay()),
        createdAt: record?.createdAt ?? stamp,
        updatedAt: stamp,
      });
      toast.success("Record saved.");
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save entry.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={id === "diesel" ? record ? "Edit diesel entry" : "Record diesel" : `${record ? "Edit" : "Add"} ${definition.name}`}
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
              parameters: effectiveEntryParameters(definition, values).filter(p =>
                id !== "diesel" || !["photo", "billPhoto", "notes"].includes(p.id)),
            }}
            values={values}
            onChange={setValues}
            isNew
            materialEntry={materialLayout && supportsStock}
            labelOverrides={id === "diesel"
              ? { litres: "Quantity (L)", costPerLitre: "Rate (₹/L)",
                  ...(meterReadingField ? { meterReading: dieselMeterReadingLabel(meterReadingField.name, meterUnit) } : {}) }
              : materialLayout ? { type: "Transaction type" } : undefined}
            afterField={afterField}
          />
        </fieldset>
        {id === "diesel" && <div className="machinery-form-result" aria-live="polite">
          <div><strong>Total amount</strong>{dieselTotal !== null && <small>{number(Number(values.litres))} L × ₹{number(Number(values.costPerLitre))}/L</small>}</div>
          <output>{dieselTotal === null ? "—" : `₹${number(dieselTotal, 2)}`}</output>
        </div>}
        {error && (
          <p role="alert" className="form-error">
            {error}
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
