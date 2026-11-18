"use client";
import { SmartSelect } from "./smart-select";
import { useState } from "react";
import { ChevronDown, Pencil, Trash2, Eye, Plus } from "lucide-react";
import { toast } from "sonner";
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
  type EmployeeType,
  type MaterialType,
} from "@/lib/models";
import { displayDate, inRange, money, number } from "@/lib/format";
import { useStore } from "./store";
import {
  Badge,
  Button,
  Confirm,
  Modal,
  PageHeading,
  SearchInput,
  Stat,
  Table,
} from "./ui";
import { RecordForm } from "./record-form";
import { useLegacyHistory, useTrackingDisplay, trackingFieldLabel, renameTrackingText, RecordDefinitionBoundary, TrackingFieldLabel, TrackingRecordValues } from "./tracking-display";
import { canWrite } from "@/lib/permissions";
import { ConsumptionSummary } from "./consumption-summary";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { CloudMediaImage } from "./cloud-media";
import { useEntryWindow } from "./entry-edit-window";
import { machineTypesForSite } from "@/lib/machine-types";
import { CompactRecordActions } from "./compact-record-actions";
import { CompactRecordCard } from "./compact-record-card";
import { WorkspaceHeaderControls } from "./overview-header";
import { MaterialRecordDetails } from "./material-record-details";
import { defaultExtraParameters } from "@/lib/default-tracking";
import { recordDefinition } from "@/lib/versioned-tracking";
import { defaultTrackingValue } from "./tracking-display";
import type { TimedEntry } from "@/lib/entry-edit-window";
type Kind = "machines" | "diesel" | "employees" | "labour" | "transactions";
type Row =
  | Machine
  | DieselLog
  | TechnicalEmployee
  | LabourAttendance
  | MaterialTransaction;
const titles: Record<Kind, [string, string, string]> = {
  machines: [
    "Machinery",
    "Manage the machines working on this site.",
    "Machine",
  ],
  diesel: [
    "Diesel Log",
    "Track diesel filled into site machinery.",
    "Diesel Entry",
  ],
  employees: [
    "Technical Employees",
    "Manage your site’s technical and company employees.",
    "Employee",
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
}: {
  row: Row;
  onClose: () => void;
  db: Database;
}) {
  const display = useTrackingDisplay();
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
        supplier={materialRow.supplier} reference={materialRow.reference} notes={materialRow.notes} additional={additional}
        createdAt={materialRow.createdAt} updatedAt={materialRow.updatedAt}/>
    </Modal></RecordDefinitionBoundary>;
  }
  return (
    <RecordDefinitionBoundary record={row}><Modal
      open
      onClose={onClose}
      title="Record details"
      description="Saved details for this project."
    >
      <dl className="details">
        {Object.entries(row)
          .filter(
            ([k]) =>
              ![
                "id",
                "projectId",
                "photo",
                "billPhoto",
                "legacyMissingBill",
                "legacyAreaMissing",
                "trackingValues",
                "trackingDefinition",
              ].includes(k),
          )
          .map(([k, v]) => (
            <div key={k}>
              <dt><TrackingFieldLabel label={k.replace(/([A-Z])/g, " $1")}/></dt>
              <dd>
                {k === "machineId"
                  ? db.machines.find((m) => m.id === v)?.name
                  : k === "date"
                    ? displayDate(String(v))
                    : k.endsWith("At")
                      ? new Date(String(v)).toLocaleString("en-IN")
                      : String(v) || "—"}
              </dd>
            </div>
          ))}
        <TrackingRecordValues record={row} details/>
        {"litres" in row && (
          <div>
            <dt>Total cost</dt>
            <dd>{money(row.litres * row.costPerLitre)}</dd>
          </div>
        )}
      </dl>
      {"billPhoto" in row &&
        (row.billPhoto ? (
          <>
            <h2>Diesel bill</h2>
            <CloudMediaImage
              className="large-photo"
              path={row.billPhoto}
              alt="Diesel bill"
            />
          </>
        ) : (
          <p className="hint">Bill missing on this older record.</p>
        ))}
      {"photo" in row && (
        <CloudMediaImage
          className="large-photo"
          path={row.photo}
          alt="Saved meter photo"
        />
      )}
    </Modal></RecordDefinitionBoundary>
  );
}
export function RecordsPage({
  kind,
  projectId,
  companyId,
  steelOnly = false,
  materialType,
  employeeType = "Technical",
}: {
  kind: Kind;
  projectId: string;
  companyId: string;
  steelOnly?: boolean;
  materialType?: MaterialType;
  employeeType?: EmployeeType;
}) {
  const { db, repo, role, readOnly, deleteOperationalRecord } = useStore();
  const display = useTrackingDisplay();
  const writable = !readOnly && canWrite(role, kind);
  const legacyOnly=useLegacyHistory();
  const [area, setArea] = useState("");
  const [search, setSearch] = useState("");
  const { from, to, outsideBoundary, minimumDate } = useReportingPeriod();
  const [machine, setMachine] = useState("");
  const [typeFilter, setTypeFilter] = useState({ projectId, type: "" });
  const type = typeFilter.projectId === projectId ? typeFilter.type : "";
  const [material, setMaterial] = useState("");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [view, setView] = useState<Row | null>(null);
  const [photo, setPhoto] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const siteMachineTypes = machineTypesForSite(db.machines, projectId);
  const selectedType =
    kind !== "transactions" && type && !siteMachineTypes.includes(type)
      ? ""
      : type;
  const [title, description, singular] = materialType
    ? [
        materialType,
        `Record dated ${materialType.toLowerCase()} receipts and consumption in ${units[materialType]}.`,
        `${materialType} Entry`,
      ]
    : kind === "employees"
      ? [
          `${employeeType} Employees`,
          `Manage this site’s ${employeeType.toLowerCase()} employees.`,
          "Employee",
        ]
      : steelOnly
        ? [
            "Steel Consumption",
            "Track where steel is consumed. Entries share the main material inventory.",
            "Steel Consumption",
          ]
        : titles[kind];
  const add = () => setEditing("new");
  const machineFor = (id: string) => db.machines.find((m) => m.id === id);
  const scopedRows = (db[kind] as Row[])
    .filter((r) => r.projectId === projectId)
    .filter(
      (r) => !materialType || ("material" in r && r.material === materialType),
    )
    .filter(
      (r) =>
        kind !== "employees" ||
        employeeTypeOf(r as TechnicalEmployee) === employeeType,
    )
    .filter(
      (r) =>
        !steelOnly ||
        ("material" in r && r.material === "Steel" && r.type === "Consumed"),
    );
  const periodRows = scopedRows.filter((r) => !("date" in r) || inRange(r.date, from, to));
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
        ("machineId" in r &&
          machineFor(r.machineId)
            ?.name.toLowerCase()
            .includes(search.toLowerCase())),
    )
    .filter((r) => !machine || ("machineId" in r && r.machineId === machine))
    .filter(
      (r) =>
        !selectedType ||
        ("type" in r && r.type === selectedType) ||
        ("machineId" in r && machineFor(r.machineId)?.type === selectedType),
    )
    .filter((r) => !material || ("material" in r && r.material === material))
    .sort((a, b) =>
      ("date" in b ? b.date : b.createdAt).localeCompare(
        "date" in a ? a.date : a.createdAt,
      ),
    );
  const actions = (r: Row) => (
    <CompactRecordActions
      name={"name" in r ? r.name : `${singular.toLowerCase()} ${"date" in r ? displayDate(r.date) : "record"}`}
      record={r}
      onView={() => setView(r)}
      onEdit={writable ? () => setEditing(r) : undefined}
      onDelete={writable ? () => setDeleting(r) : undefined}
    />
  );
  const columns: { title: string; className?: string; render: (r: Row) => React.ReactNode }[] =
    kind === "machines"
      ? [
          {
            title: "Machine",
            render: (r) => <strong>{(r as Machine).name}</strong>,
          },
          { title: "Type", render: (r) => (r as Machine).type },
          {
            title: "Identification",
            render: (r) => (r as Machine).identification || "—",
          },
          {
            title: "Status",
            render: (r) => <Badge>{(r as Machine).status}</Badge>,
          },
        ]
      : kind === "employees"
        ? [
            {
              title: "Name",
              render: (r) => <strong>{(r as TechnicalEmployee).name}</strong>,
            },
            {
              title: "Designation",
              render: (r) => (r as TechnicalEmployee).designation,
            },
            {
              title: "Employee code",
              render: (r) => (r as TechnicalEmployee).code || "—",
            },
            {
              title: "Status",
              render: (r) => <Badge>{(r as TechnicalEmployee).status}</Badge>,
            },
          ]
        : kind === "labour"
          ? [
              {
                title: "Date",
                render: (r) => displayDate((r as LabourAttendance).date),
              },
              {
                title: "Labourers present",
                className: "numeric-column",
                render: (r) => (
                  <strong>{number((r as LabourAttendance).count, 0)}</strong>
                ),
              },
              {
                title: "Notes",
                render: (r) => (
                  <span className="truncate-note">
                    {(r as LabourAttendance).notes || "—"}
                  </span>
                ),
              },
            ]
          : kind === "diesel"
            ? [
                {
                  title: "Date",
                  render: (r) => displayDate((r as DieselLog).date),
                },
                {
                  title: "Machine / type",
                  render: (r) => (
                    <div>
                      <strong>
                        {machineFor((r as DieselLog).machineId)?.name}
                      </strong>
                      <small className="cell-sub">
                        {machineFor((r as DieselLog).machineId)?.type}
                      </small>
                    </div>
                  ),
                },
                {
                  title: "Diesel filled",
                  className: "numeric-column",
                  render: (r) => `${number((r as DieselLog).litres)} L`,
                },
                {
                  title: "₹ / L",
                  className: "numeric-column",
                  render: (r) => money((r as DieselLog).costPerLitre),
                },
                {
                  title: "Total cost",
                  className: "numeric-column",
                  render: (r) => (
                    <strong>
                      {money(
                        (r as DieselLog).litres * (r as DieselLog).costPerLitre,
                      )}
                    </strong>
                  ),
                },
                {
                  title: "Meter",
                  className: "numeric-column",
                  render: (r) => number((r as DieselLog).meterReading),
                },
                {
                  title: "Meter photo",
                  render: (r) => (
                    <button
                      className="photo-button"
                      aria-label="Preview meter photo"
                      onClick={() => setPhoto((r as DieselLog).photo)}
                    >
                      <CloudMediaImage
                        path={(r as DieselLog).photo}
                        alt="Meter"
                      />
                    </button>
                  ),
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
                  render: (r) => (
                    <Badge className="material-type-badge">{(r as MaterialTransaction).type}</Badge>
                  ),
                },
                {
                  title: "Quantity",
                  className: "numeric-column",
                  render: (r) => number((r as MaterialTransaction).quantity),
                },
                {
                  title: "Unit",
                  render: (r) => units[(r as MaterialTransaction).material],
                },
              ];
  if (kind === "diesel")
    columns.push({
      title: "Bill",
      render: (r) =>
        (r as DieselLog).billPhoto ? (
          <button
            className="photo-button"
            aria-label="Preview diesel bill"
            onClick={() => setPhoto((r as DieselLog).billPhoto)}
          >
            <CloudMediaImage
              path={(r as DieselLog).billPhoto}
              alt="Diesel bill"
            />
          </button>
        ) : (
          <span className="hint">Missing (legacy)</span>
        ),
    });
  columns.push({ title: "Actions", render: actions });
  const litres =
      kind === "diesel"
        ? (rows as DieselLog[]).reduce((s, r) => s + r.litres, 0)
        : 0,
    cost =
      kind === "diesel"
        ? (rows as DieselLog[]).reduce(
            (s, r) => s + r.litres * r.costPerLitre,
            0,
          )
        : 0;
  return (
    <>
      <PageHeading
        title={title}
        description={description}
        action={["diesel", "labour", "transactions"].includes(kind)
          ? <WorkspaceHeaderControls action={!legacyOnly && writable && <Button onClick={add}><Plus size={16} />Add {singular}</Button>} />
          : !legacyOnly && writable && <Button onClick={add}><Plus size={16} />Add {singular}</Button>}
      />
      {steelOnly && (
        <ConsumptionSummary
          projectId={projectId}
          from={from}
          to={to}
          area={area}
        />
      )}
      {kind === "diesel" && (
        <div className="stats-grid three compact-record-stats">
          <Stat
            label="Total diesel filled"
            value={`${number(litres)} L`}
          />
          <Stat
            label="Total diesel cost"
            value={money(cost)}
          />
          <Stat
            label="Average cost / litre"
            value={money(litres ? cost / litres : 0)}
            detail="Weighted by litres filled"
          />
        </div>
      )}
      <div className="compact-record-controls">
      <div className="filters compact-record-filters">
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
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={`Search ${title.toLowerCase()}…`}
        />
        {kind === "diesel" && (
          <SmartSelect
            aria-label="Filter machine"
            value={machine}
            onChange={(e) => setMachine(e.target.value)}
          >
            <option value="">All machines</option>
            {db.machines
              .filter((m) => m.projectId === projectId)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </SmartSelect>
        )}
        {["diesel", "machines", "transactions"].includes(kind) && (
          <SmartSelect
            aria-label="Filter type"
            value={selectedType}
            onChange={(e) => setTypeFilter({ projectId, type: e.target.value })}
          >
            <option value="">
              All {kind === "transactions" ? "transactions" : "machine types"}
            </option>
            {(kind === "transactions"
              ? ["Received", "Consumed"]
              : siteMachineTypes
            ).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </SmartSelect>
        )}
        {kind === "transactions" && !steelOnly && !materialType && (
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
      </div>
      </div>
      {from && to && from > to && (
        <p className="error-message">
          {outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}
        </p>
      )}
      <Table
        key={`${search}-${from}-${to}-${machine}-${selectedType}-${material}`}
        className={kind === "machines" ? "machinery-records-table" : kind === "diesel" ? "diesel-record-table" : kind === "transactions" ? "tracking-record-table material-record-table" : "tracking-record-table"}
        rows={rows}
        recordList={{
          totalCount: viewableRecordCount(scopedRows, minimumDate),
          periodCount: periodRows.length,
          onClear: () => { setSearch(""); setArea(""); setMachine(""); setTypeFilter({ projectId, type: "" }); setMaterial(""); },
          onChangePeriod: ["diesel", "labour", "transactions"].includes(kind) ? openReportingPeriodSelector : undefined,
        }}
        columns={columns}
        mobileCard={kind === "diesel" ? (row) => {
          const entry = row as DieselLog;
          const machineName = machineFor(entry.machineId);
          return <CompactRecordCard
            title={machineName?.name ?? "Unknown machine"}
            date={displayDate(entry.date)}
            subtitle={machineName?.type ?? "—"}
            fields={[
              { label: "Diesel filled", value: `${number(entry.litres)} L` },
              { label: "Total cost", value: money(entry.litres * entry.costPerLitre) },
              { label: "₹ / L", value: money(entry.costPerLitre) },
              { label: "Meter", value: number(entry.meterReading) },
            ]}
            extra={<TrackingRecordValues record={entry} />}
            attachments={<>
              <div><span>Meter photo</span><button type="button" className="photo-button" aria-label={`Preview meter photo for ${machineName?.name ?? "machine"}`} onClick={() => setPhoto(entry.photo)}><CloudMediaImage path={entry.photo} alt="Meter" /></button></div>
              <div><span>Bill</span>{entry.billPhoto ? <button type="button" className="photo-button" aria-label={`Preview diesel bill for ${machineName?.name ?? "machine"}`} onClick={() => setPhoto(entry.billPhoto)}><CloudMediaImage path={entry.billPhoto} alt="Diesel bill" /></button> : <span className="hint">Missing (legacy)</span>}</div>
            </>}
            actions={<CompactRecordActions name={`diesel entry ${displayDate(entry.date)}`} record={entry} onView={() => setView(entry)} onEdit={writable ? () => setEditing(entry) : undefined} onDelete={writable ? () => setDeleting(entry) : undefined} />}
          />;
        } : (row) => {
          if (kind === "machines") {
            const entry = row as Machine;
            return <CompactRecordCard title={entry.name} date={<Badge>{entry.status}</Badge>}
              fields={[{ label: trackingFieldLabel(display, "Machine type"), value: entry.type }, { label: trackingFieldLabel(display, "Identification"), value: entry.identification || "—" }]}
              extra={<TrackingRecordValues record={entry} />} actions={actions(entry)} />;
          }
          if (kind === "employees") {
            const entry = row as TechnicalEmployee;
            return <CompactRecordCard title={entry.name} date={<Badge>{entry.status}</Badge>}
              fields={[{ label: trackingFieldLabel(display, "Designation"), value: entry.designation }, { label: trackingFieldLabel(display, "Employee code"), value: entry.code || "—" }]}
              extra={<TrackingRecordValues record={entry} />} actions={actions(entry)} />;
          }
          if (kind === "labour") {
            const entry = row as LabourAttendance;
            return <CompactRecordCard title={displayDate(entry.date)} date="Labour count"
              fields={[{ label: trackingFieldLabel(display, "Labourers present"), value: number(entry.count, 0) }, ...(entry.notes ? [{ label: trackingFieldLabel(display, "Notes"), value: entry.notes }] : [])]}
              extra={<TrackingRecordValues record={entry} />} actions={actions(entry)} />;
          }
          const entry = row as MaterialTransaction;
          return <CompactRecordCard title={materialType ? displayDate(entry.date) : renameTrackingText(display, entry.material)} date={materialType ? <Badge className="material-type-badge">{entry.type}</Badge> : displayDate(entry.date)} subtitle={materialType ? undefined : <Badge className="material-type-badge">{entry.type}</Badge>}
            fields={[
              { label: trackingFieldLabel(display, "Quantity"), value: number(entry.quantity) },
              { label: "Unit", value: units[entry.material] },
            ]}
            extra={<TrackingRecordValues record={entry} />} actions={actions(entry)} />;
        }}
        empty={search ? `No matching ${title.toLowerCase()} records` : `No ${title.toLowerCase()} records yet`}
        emptyDescription={search ? "Try a different search or filter." : "Add the first record for this site."}
        illustration={!search && (db[kind] as Row[]).every((row) => row.projectId !== projectId)
          ? kind === "employees" ? "employees" : kind === "machines" ? "machinery" : kind === "transactions" ? "materials" : "records"
          : undefined}
        action={
          !legacyOnly && writable ? <Button variant="secondary" onClick={add}>
            Add {singular}
          </Button> : undefined
        }
      />
      {kind === "diesel" && rows.length > 0 && (
        <div className="panel machine-breakdown">
          <h2>Diesel by machine</h2>
          <p>Totals for the current filters</p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Machine</th>
                  <th>Diesel filled</th>
                  <th>Diesel cost</th>
                </tr>
              </thead>
              <tbody>
                {db.machines
                  .filter((m) => m.projectId === projectId)
                  .map((m) => {
                    const matching = (rows as DieselLog[]).filter(
                      (r) => r.machineId === m.id,
                    );
                    return (
                      <tr key={m.id}>
                        <td>{m.name} <span className="cell-sub">{m.type}</span></td>
                        <td>
                          {number(matching.reduce((s, r) => s + r.litres, 0))} L
                        </td>
                        <td>
                          {money(
                            matching.reduce(
                              (s, r) => s + r.litres * r.costPerLitre,
                              0,
                            ),
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {editing && (
        <RecordForm
          defaults={
            steelOnly
              ? { material: "Steel", type: "Consumed" }
              : materialType
                ? { material: materialType }
                : kind === "employees"
                  ? { employeeType }
                  : undefined
          }
          lockedFields={
            steelOnly
              ? ["material", "type"]
              : materialType
                ? ["material"]
                : kind === "employees"
                  ? ["employeeType"]
                  : []
          }
          collection={kind}
          projectId={projectId}
          companyId={companyId}
          record={editing === "new" ? undefined : editing}
          title={`${editing === "new" ? "Add" : "Edit"} ${singular}`}
          onClose={() => setEditing(null)}
        />
      )}
      <Confirm
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${singular.toLowerCase()}?`}
        description={
          kind === "employees"
            ? "Employees with attendance history cannot be deleted. Mark them inactive instead to preserve the record."
            : "This record will be permanently removed and statistics will recalculate."
        }
        busy={deleteBusy}
        onConfirm={() =>
          void (async () => {
            if (!deleting || deleteBusy) return;
            setDeleteBusy(true);
            try {
              if (kind === "machines") repo.remove(kind, deleting.id);
              else await deleteOperationalRecord(kind, deleting.id);
              setDeleting(null);
              toast.success("Record deleted.");
            } catch (e) {
              const message = e instanceof Error ? e.message : "Delete failed.";
              toast.error(message);
              if (kind === "employees" && message.includes("Deactivate")) {
                setEditing(deleting);
                setDeleting(null);
              }
            } finally {
              setDeleteBusy(false);
            }
          })()
        }
      />
      {view && (
        <RecordDetails row={view} db={db} onClose={() => setView(null)} />
      )}
      {photo && (
        <Modal
          open
          onClose={() => setPhoto("")}
          title="Meter photo"
          description="Meter reading at the time diesel was filled."
        >
          <CloudMediaImage
            className="large-photo"
            path={photo}
            alt="Meter reading at refuelling"
          />
        </Modal>
      )}
    </>
  );
}
