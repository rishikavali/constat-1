"use client";
import { SmartSelect } from "./smart-select";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { replaceRegisterQuery, useRegisterNavigation } from "./register-navigation";
import { ChevronDown, Pencil, Trash2, Eye, Plus } from "lucide-react";
import {
  consumptionAreas,
  Database,
  Machine,
  DieselLog,
  TechnicalEmployee,
  LabourAttendance,
  MaterialTransaction,
  materials,
  units,
  employeeTypeOf,
  type MaterialType,
} from "@/lib/models";
import { displayDate, inRange, money, number } from "@/lib/format";
import { useStore } from "./store";
import {
  Badge,
  Button,
  Modal,
  SearchInput,
  Table,
} from "./ui";
import { RecordForm } from "./record-form";
import { useLegacyHistory, useTrackingDisplay, RecordDefinitionBoundary, TrackingFieldLabel, TrackingRecordValues } from "./tracking-display";
import { canWrite } from "@/lib/permissions";
import { ConsumptionSummary } from "./consumption-summary";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { RecordAttachment } from "./record-attachment";
import { useEntryWindow } from "./entry-edit-window";
import { RecordViewActions } from "./record-view-actions";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { MaterialRecordDetails } from "./material-record-details";
import { defaultExtraParameters } from "@/lib/default-tracking";
import { recordDefinition } from "@/lib/versioned-tracking";
import { defaultTrackingValue } from "./tracking-display";
import { dieselAmount } from "@/lib/diesel-amount";
import { DashboardStandingDateRange } from "./reporting-period";
import { machineAddedInRange, machineRegisterValue, machineTypeField, siteMachineRecords } from "@/lib/machine-register";
import { machineRegisterColumns, machineTypeColumn } from "./machine-register-columns";
import { useSiteMachineRecords } from "./use-site-machine-records";
import type { TimedEntry } from "@/lib/entry-edit-window";
type Kind = "machines" | "diesel" | "labour" | "transactions";
type Row =
  | Machine
  | DieselLog
  | LabourAttendance
  | MaterialTransaction;
const titles: Record<Kind, [string, string, string]> = {
  machines: [
    "Machines",
    "Manage the machines available at this site.",
    "Machine",
  ],
  diesel: [
    "Diesel Log",
    "View and record diesel entries for this site.",
    "Diesel Entry",
  ],
  labour: [
    "Labour Count / Day",
    "Record the daily number of labourers on site.",
    "Labour Count / Day",
  ],
  transactions: [
    "Material Log",
    "Record materials received and consumed on site.",
    "Material Transaction",
  ],
};
export function labourRegisterColumns<T>(labour: (row: T) => { date: string; count?: number; notes?: string }) {
  return [
    { title: "Sl. No.", className: "work-serial", render: (_row: T, index: number) => index + 1 },
    { title: "Date", render: (row: T) => displayDate(labour(row).date) },
    { title: "Labourers present", className: "work-numeric", render: (row: T) => {
      const count = labour(row).count;
      return count === undefined ? "—" : <strong>{number(count, 0)}</strong>;
    } },
    { title: "Notes", render: (row: T) => <span className="truncate-note">{labour(row).notes?.trim() || "—"}</span> },
  ];
}
export function RowActions({
  onView,
  onEdit,
  onDelete,
  disabled = false,
  record,
  mobileMenuLabel,
}: {
  onView?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  disabled?: boolean;
  record?: TimedEntry;
  mobileMenuLabel?: string;
}) {
  const window = useEntryWindow(record, !!record && "date" in record);
  disabled = disabled || window.locked;
  if (mobileMenuLabel) return (
    <details className="mobile-machine-actions">
      <summary aria-label={`Actions for ${mobileMenuLabel}`}>
        Actions <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="mobile-machine-action-list">
        {onView && <button type="button" onClick={onView}><Eye size={16} />View</button>}
        {onEdit && <button type="button" disabled={disabled} onClick={onEdit}><Pencil size={16} />Edit</button>}
        {onDelete && <button type="button" className="delete-button" disabled={disabled} onClick={onDelete}><Trash2 size={16} />Delete</button>}
      </div>
    </details>
  );
  return (
    <div className="row-actions">
      {window.message && <small className="entry-window-notice">{window.message}</small>}
      {onView && (
        <button
          className="icon-button"
          title="View record"
          aria-label="View record"
          onClick={onView}
        >
          <Eye size={16} />
        </button>
      )}
      {onEdit && (
        <button
          disabled={disabled}
          className="icon-button"
          title="Edit record"
          aria-label="Edit record"
          onClick={onEdit}
        >
          <Pencil size={16} />
        </button>
      )}
      {onDelete && (
        <button
          disabled={disabled}
          className="icon-button delete-button"
          title="Delete record"
          aria-label="Delete record"
          onClick={onDelete}
        >
          <Trash2 size={16} />
        </button>
      )}
    </div>
  );
}
export function RecordDetails({
  row,
  onClose,
  db,
  actions,
}: {
  row: Row | TechnicalEmployee;
  onClose: () => void;
  db: Database;
  actions?: React.ReactNode;
}) {
  const display = useTrackingDisplay();
  const { trackingMetricIds, trackingViewMetricIds } = useStore();
  if ("material" in row) {
    const materialRow = row as MaterialTransaction;
    const savedDefinition = display ? recordDefinition(materialRow, display.config) : undefined;
    const parameters = savedDefinition ? defaultExtraParameters(savedDefinition) : [];
    const byId = new Map(parameters.map((field) => [field.id, field]));
    const additional = [
      ...(materialRow.vehicle?.trim() ? [{ label: "Vehicle", value: materialRow.vehicle }] : []),
      ...(materialRow.area?.trim() ? [{ label: "Consumption area", value: materialRow.area }] : []),
      ...Object.entries(materialRow.trackingValues ?? {}).filter(([, value]) => value.trim()).map(([id, value]) => {
        const field = byId.get(id);
        return { label: field?.name ?? id, value: field ? defaultTrackingValue(value, field.dataType, field.unit ?? "") : value };
      }),
    ];
    return <RecordDefinitionBoundary record={materialRow}><Modal open onClose={onClose} title={`${materialRow.material} entry`} description="Saved material details." className="material-detail-modal">
      <MaterialRecordDetails date={materialRow.date} type={materialRow.type} quantity={materialRow.quantity} unit={savedDefinition?.parameters.find((field) => field.id === "quantity")?.unit || units[materialRow.material]}
        supplier={materialRow.supplier} reference={materialRow.reference} notes={materialRow.notes} additional={additional} />
      {actions}
    </Modal></RecordDefinitionBoundary>;
  }
  const diesel = "litres" in row ? row : undefined;
  const machine = diesel && siteMachineRecords(db, diesel.projectId, trackingViewMetricIds ?? trackingMetricIds)
    .get(diesel.machineId)?.values;
  const title = diesel ? `Diesel entry · ${displayDate(diesel.date)}`
    : "name" in row ? row.name : `Labour count · ${displayDate(row.date)}`;
  const amount = diesel ? dieselAmount(diesel) : null;
  const meterUnit = diesel?.meterUnit === "Hours" ? "h" : diesel?.meterUnit === "Kilometres" ? "km" : diesel?.meterUnit;
  return <RecordDefinitionBoundary record={row}><Modal open onClose={onClose} title={title} description={null}>
    <dl className="details">
      {diesel && <>
        <div><dt>Machine</dt><dd><strong>{machine?.name || "Historical machine"}</strong></dd></div>
        <div><dt>{machineTypeField.title}</dt><dd>{machineRegisterValue(machine, "type")}</dd></div>
        <div><dt>Date</dt><dd>{displayDate(diesel.date)}</dd></div>
        <div><dt>Diesel filled</dt><dd>{number(diesel.litres, 6)} L</dd></div>
        <div><dt>Total cost</dt><dd>{amount === null ? "—" : money(amount)}</dd></div>
        {Number.isFinite(diesel.costPerLitre) && <div><dt>Rate per litre</dt><dd>{money(diesel.costPerLitre)}/L</dd></div>}
        <div><dt>Meter reading</dt><dd>{number(diesel.meterReading, 6)}{meterUnit ? ` ${meterUnit}` : ""}</dd></div>
        {diesel.notes && <div><dt>Notes</dt><dd>{diesel.notes}</dd></div>}
      </>}
      {"identification" in row && <>
        <div><dt>{machineTypeField.title}</dt><dd>{machineRegisterValue(row, "type")}</dd></div>
        <div><dt><TrackingFieldLabel label="Identification" /></dt><dd>{row.identification || "—"}</dd></div>
        {row.meterUnit && <div><dt>Meter unit</dt><dd>{row.meterUnit}</dd></div>}
      </>}
      {"designation" in row && <>
        <div><dt><TrackingFieldLabel label="Designation" /></dt><dd>{row.designation}</dd></div>
        <div><dt>Employee code</dt><dd>{row.code || "—"}</dd></div>
        <div><dt>Employee type</dt><dd>{employeeTypeOf(row)}</dd></div>
      </>}
      {"status" in row && <div><dt>Status</dt><dd><Badge>{row.status}</Badge></dd></div>}
      {"count" in row && <>
        <div><dt>Date</dt><dd>{displayDate(row.date)}</dd></div>
        <div><dt>Labourers present</dt><dd>{number(row.count, 0)}</dd></div>
        {row.notes && <div><dt>Notes</dt><dd>{row.notes}</dd></div>}
      </>}
      <TrackingRecordValues record={row} details />
      {diesel?.billPhoto && <div><dt>Diesel bill</dt><dd><RecordAttachment path={diesel.billPhoto} title="Diesel bill" /></dd></div>}
      {diesel?.photo && <div><dt>Meter photo</dt><dd><RecordAttachment path={diesel.photo} title="Saved meter photo" /></dd></div>}
    </dl>
    {actions}
  </Modal></RecordDefinitionBoundary>;
}

export function RecordsPage({
  kind,
  projectId,
  companyId,
  steelOnly = false,
  materialType,
}: {
  kind: Kind;
  projectId: string;
  companyId: string;
  steelOnly?: boolean;
  materialType?: MaterialType;
}) {
  const { db, repo, role, readOnly, deleteOperationalRecord } = useStore();
  const searchParams = useSearchParams();
  const workforceRegister = kind === "labour";
  const writable = !readOnly && canWrite(role, kind);
  const legacyOnly=useLegacyHistory();
  const [area, setArea] = useState("");
  const { search, setSearch, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId);
  const { from, to, outsideBoundary, minimumDate, period, setPeriod } = useReportingPeriod();
  useEffect(() => { if ((kind === "diesel" || kind === "machines") && !searchParams.get("period") && period.preset === "Today") setPeriod({ preset: "All time" }); }, [kind, period.preset, searchParams, setPeriod]);
  const machine = kind === "diesel" ? searchParams.get("machineId") ?? "" : "";
  const clearMachine = () => replaceRegisterQuery(params => params.delete("machineId"));
  const material = kind === "transactions" && !materialType ? searchParams.get("material") ?? "" : "";
  const setMaterial = (next: string) => replaceRegisterQuery(params => {
    if (next) params.set("material", next);
    else params.delete("material");
  });
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [title, description, singular] = materialType
    ? [
        materialType,
        `Record dated ${materialType.toLowerCase()} receipts and consumption in ${units[materialType]}.`,
        `${materialType} Entry`,
      ]
    : steelOnly
        ? [
            "Steel Consumption",
            "Track where steel is consumed. Entries share the main material inventory.",
            "Steel Consumption",
          ]
        : titles[kind];
  const add = () => setEditing("new");
  const addLabel = kind === "labour" ? "Record labour count" : `Add ${singular}`;
  const machines = useSiteMachineRecords(kind === "diesel" ? projectId : undefined);
  const machineFor = (id: string) => machines.get(id)?.values;
  const scopedRows = (db[kind] as Row[])
    .filter((r) => r.projectId === projectId)
    .filter(
      (r) => !materialType || ("material" in r && r.material === materialType),
    )
    .filter(
      (r) =>
        !steelOnly ||
        ("material" in r && r.material === "Steel" && r.type === "Consumed"),
    );
  const view = scopedRows.find(row => row.id === detailId &&
    (!minimumDate || !("date" in row) || row.date >= minimumDate));
  const filters = `${search}:${from}:${to}:${machine}:${area}:${material}`;
  const periodRows = scopedRows.filter((r) => kind === "machines"
    ? machineAddedInRange(r.createdAt, from, to)
    : !("date" in r) || inRange(r.date, from, to));
  const rows = periodRows
    .filter((r) => !area || ("area" in r && r.area === area))
    .filter(
      (r) =>
        !search ||
        Object.entries(r)
          .filter(
            ([k]) =>
              ![
                "photo",
                "billPhoto",
                "projectId",
                "createdAt",
                "updatedAt",
                "id",
              ].includes(k),
          )
          .some(([, v]) =>
            String(v).toLowerCase().includes(search.toLowerCase()),
          ) ||
        ("machineId" in r && [machineFor(r.machineId)?.name, machineFor(r.machineId)?.type]
          .some(value => value?.toLowerCase().includes(search.toLowerCase()))),
    )
    .filter((r) => !machine || ("machineId" in r && r.machineId === machine))
    .filter((r) => !material || ("material" in r && r.material === material))
    .sort((a, b) => {
      const byDate = ("date" in b ? b.date : b.createdAt).localeCompare("date" in a ? a.date : a.createdAt);
      return byDate || (kind === "diesel" ? b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id) : 0);
    });
  const recordLabel = (row: Row) => "name" in row ? row.name : `${singular.toLowerCase()} on ${"date" in row ? displayDate(row.date) : "record"}`;
  const columns: { title: string; className?: string; render: (r: Row, index: number) => React.ReactNode }[] =
    kind === "machines"
      ? machineRegisterColumns((row: Row) => row as Machine)
      : kind === "labour"
          ? labourRegisterColumns((r: Row) => r as LabourAttendance)
          : kind === "diesel"
            ? [
                { title: "Sl. No.", className: "work-serial", render: (_row, index) => index + 1 },
                {
                  title: "Date",
                  className: "machine-date-column",
                  render: (r) => displayDate((r as DieselLog).date),
                },
                { title: "Machine", className: "machine-name-column", render: (r) => machineFor((r as DieselLog).machineId)?.name || "Historical machine" },
                machineTypeColumn((r: Row) => machineFor((r as DieselLog).machineId)),
                {
                  title: "Quantity",
                  className: "numeric-column",
                  render: (r) => <span className="machinery-register-measure"><strong>{number((r as DieselLog).litres)}</strong>{" "}<span className="work-unit">L</span></span>,
                },
                {
                  title: "Amount",
                  className: "numeric-column",
                  render: (r) => {
                    const amount = dieselAmount(r as DieselLog);
                    return amount === null ? "—" : <strong>{money(amount)}</strong>;
                  },
                },
              ]
            : [
                {
                  title: "Date",
                  render: (r) => displayDate((r as MaterialTransaction).date),
                },
                ...(!materialType ? [{
                  title: "Material",
                  render: (r: Row) => (
                    <strong>{(r as MaterialTransaction).material}</strong>
                  ),
                }] : []),
                {
                  title: "Type",
                  render: (r) => (r as MaterialTransaction).type,
                },
                {
                  title: "Quantity",
                  className: "numeric-column",
                  render: (r) => <strong>{number((r as MaterialTransaction).quantity)}</strong>,
                },
                {
                  title: "Unit",
                  className: "work-unit",
                  render: (r) => units[(r as MaterialTransaction).material],
                },
              ];
  const tableClass = kind === "machines" ? "machinery-records-table machinery-register-table work-value-table"
    : kind === "diesel" ? "diesel-record-table machinery-register-table work-value-table"
    : workforceRegister ? "workforce-register-table labour-register-table work-value-table"
    : "tracking-record-table material-record-table";
  const addAction = !legacyOnly && writable && <Button className={kind === "machines" ? "machines-add-action" : kind === "diesel" ? "diesel-add-action" : undefined}
    onClick={add}><Plus size={16} />{kind === "machines" ? "Add machine" : kind === "diesel" ? "Record diesel" : addLabel}</Button>;
  return (
    <div className={kind === "diesel" ? "diesel-page machinery-register" : kind === "machines" ? "machines-page" : workforceRegister ? "workforce-register" : undefined}>
      <RegisterHeader
        title={title}
        description={description}
        dateControl={kind === "machines" || kind === "diesel" ? <DashboardStandingDateRange label={kind === "machines" ? "Machines" : "Diesel Log"} />
          : undefined}
      />
      <RegisterToolbar
        search={<SearchInput value={search} onChange={setSearch}
          placeholder={kind === "diesel" || kind === "labour" ? "Search records…" : `Search ${title.toLowerCase()}…`} />}
        action={addAction}
        searchAside={kind === "transactions" && <>
        {steelOnly && (
          <SmartSelect
            aria-label="Filter consumption area"
            value={area}
            onChange={(e) => setArea(e.target.value)}
          >
            <option value="">All consumption areas</option>
            {consumptionAreas.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </SmartSelect>
        )}
        {!steelOnly && !materialType && (
          <SmartSelect
            aria-label="Filter material"
            value={material}
            onChange={(e) => setMaterial(e.target.value)}
          >
            <option value="">All materials</option>
            {materials.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </SmartSelect>
        )}
        </>} />
      {steelOnly && <ConsumptionSummary projectId={projectId} from={from} to={to} area={area} />}
      {kind === "diesel" && machine && <div className="machinery-register-filter" role="status">
        <span>Machine: <strong>{machineFor(machine)?.name || (scopedRows.some(row => "machineId" in row && row.machineId === machine)
          ? "Historical machine" : "Unavailable machine")}</strong></span>
        <button type="button" onClick={clearMachine}>Clear machine filter</button>
      </div>}
      {detailId && !view && <p className="info-note" role="status">
        This record is unavailable. <button className="text-link" type="button" onClick={closeDetail}>Dismiss</button>
      </p>}
      {from && to && from > to && (
        <p className="error-message">
          {outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}
        </p>
      )}
      <Table
        key={filters}
        className={tableClass}
        showAdditionalFields={kind === "transactions"}
        recordNoun={kind === "machines" ? "machine" : "record"}
        rows={rows}
        recordList={{
          totalCount: viewableRecordCount(scopedRows, minimumDate),
          periodCount: periodRows.length,
          history: { scope, filters },
          onClear: () => { setSearch(""); setArea(""); if (machine) clearMachine(); if (material) setMaterial(""); },
          onChangePeriod: openReportingPeriodSelector,
        }}
        columns={columns}
        rowView={{ label: row => `View ${recordLabel(row)}`, open: row => openDetail(row.id) }}
        empty={search ? `No matching ${title.toLowerCase()} records` : `No ${title.toLowerCase()} records yet`}
        emptyDescription={search ? "Try a different search or filter." : "Add the first record for this site."}
        illustration={!search && (db[kind] as Row[]).every((row) => row.projectId !== projectId)
          ? kind === "machines" ? "machinery" : kind === "transactions" ? "materials" : "records"
          : undefined}
        action={
          !legacyOnly && writable ? <Button variant="secondary" onClick={add}>
            {kind === "machines" ? "Add machine" : kind === "diesel" ? "Record diesel" : addLabel}
          </Button> : undefined
        }
      />
      {editing && (
        <RecordForm
          defaults={
            steelOnly
              ? { material: "Steel", type: "Consumed" }
              : materialType
                ? { material: materialType }
                : undefined
          }
          lockedFields={
            steelOnly
              ? ["material", "type"]
              : materialType
                ? ["material"]
                : []
          }
          collection={kind}
          projectId={projectId}
          companyId={companyId}
          record={editing === "new" ? undefined : editing}
          title={kind === "diesel" ? editing === "new" ? "Record diesel" : "Edit diesel entry" : `${editing === "new" ? "Add" : "Edit"} ${singular}`}
          onClose={() => setEditing(null)}
        />
      )}
      {view && (
        <RecordDetails row={view} db={db} onClose={closeDetail}
          actions={<RecordViewActions record={view} onClose={closeDetail} deleteTitle={`Delete ${recordLabel(view)}?`}
            onEdit={writable ? () => { setEditing(view); closeDetail(); } : undefined}
            onDelete={writable ? async () => {
              if (kind === "machines") repo.remove(kind, view.id);
              else await deleteOperationalRecord(kind, view.id);
            } : undefined} />} />
      )}
    </div>
  );
}
