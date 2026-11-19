"use client";
import { SmartSelect } from "./smart-select";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
import { dieselAmount } from "@/lib/diesel-amount";
import { DashboardStandingDateRange } from "./reporting-period";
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
    "Machines",
    "Manage the machines available at this site.",
    "Machine",
  ],
  diesel: [
    "Diesel Log",
    "View and record diesel entries for this site.",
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
  actions,
}: {
  row: Row;
  onClose: () => void;
  db: Database;
  actions?: React.ReactNode;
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
                ...("litres" in row ? ["costPerLitre", "amount"] : []),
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
            <dd>{dieselAmount(row) === null ? "—" : money(dieselAmount(row)!)}</dd>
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
      {actions && <div className="machine-detail-actions">{actions}</div>}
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
  const router = useRouter();
  const searchParams = useSearchParams();
  const display = useTrackingDisplay();
  const writable = !readOnly && canWrite(role, kind);
  const legacyOnly=useLegacyHistory();
  const [area, setArea] = useState("");
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const { from, to, outsideBoundary, minimumDate, period, setPeriod } = useReportingPeriod();
  useEffect(() => { if (kind === "diesel" && period.preset === "Today") setPeriod({ preset: "All time" }); }, [kind, period.preset, setPeriod]);
  const machine = kind === "diesel" ? searchParams.get("machineId") ?? "" : "";
  const clearMachine = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("machineId");
    router.replace(`${url.pathname}${url.search}${url.hash}`);
  };
  const [typeFilter, setTypeFilter] = useState({ projectId, type: "" });
  const type = typeFilter.projectId === projectId ? typeFilter.type : "";
  const [material, setMaterial] = useState("");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [view, setView] = useState<Row | null>(null);
  const detailWindow = useEntryWindow(view && "date" in view ? view : undefined, kind === "diesel");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const siteMachineTypes = machineTypesForSite(db.machines, projectId);
  const selectedType =
    kind === "machines" || (kind !== "transactions" && type && !siteMachineTypes.includes(type))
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
  const machineFor = (id: string) => db.machines.find((m) => m.id === id && m.projectId === projectId);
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
    .sort((a, b) => (sortOrder === "oldest" && kind === "diesel" ? -1 : 1) *
      ("date" in b ? b.date : b.createdAt).localeCompare("date" in a ? a.date : a.createdAt));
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
            render: (r) => (r as Machine).name,
          },
          {
            title: "Identification",
            render: (r) => (r as Machine).identification || "—",
          },
          {
            title: "Meter unit",
            render: (r) => (r as Machine).meterUnit || "—",
          },
          {
            title: "Status",
            render: (r) => <Badge className="machine-status-badge">{(r as Machine).status}</Badge>,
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
                { title: "Machine", render: (r) => machineFor((r as DieselLog).machineId)?.name || "Historical machine" },
                {
                  title: "Quantity",
                  className: "numeric-column",
                  render: (r) => `${number((r as DieselLog).litres)} L`,
                },
                {
                  title: "Amount",
                  className: "numeric-column",
                  render: (r) => { const amount = dieselAmount(r as DieselLog); return amount === null ? "—" : money(amount); },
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
  if (kind === "machines" || kind === "diesel") columns.push({ title: "", className: "machine-view-column", render: (row) =>
    <Button type="button" variant="secondary" aria-label={kind === "machines" ? `View ${(row as Machine).name}` : `View diesel entry on ${displayDate((row as DieselLog).date)}`} onClick={() => setView(row)}>View</Button> });
  else columns.push({ title: "Actions", render: actions });
  return (
    <div className={kind === "diesel" ? "diesel-page" : undefined}>
      <PageHeading
        title={title}
        description={description}
        action={kind === "diesel" ? !legacyOnly && writable && <Button onClick={add}><Plus size={16} />Add record</Button> : ["labour", "transactions"].includes(kind)
          ? <WorkspaceHeaderControls action={!legacyOnly && writable && <Button onClick={add}><Plus size={16} />Add {singular}</Button>} />
          : !legacyOnly && writable && <Button onClick={add}><Plus size={16} />{kind === "machines" ? "Add machine" : `Add ${singular}`}</Button>}
      />
      {steelOnly && (
        <ConsumptionSummary
          projectId={projectId}
          from={from}
          to={to}
          area={area}
        />
      )}
      <div className="compact-record-controls">
      <div className={`filters compact-record-filters${kind === "machines" ? " machines-search" : ""}`}>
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
          placeholder={kind === "diesel" ? "Search records…" : `Search ${title.toLowerCase()}…`}
        />
        {kind === "transactions" && (
          <SmartSelect
            aria-label="Filter type"
            value={selectedType}
            onChange={(e) => setTypeFilter({ projectId, type: e.target.value })}
          >
            <option value="">
              All transactions
            </option>
            {["Received", "Consumed"].map((t) => (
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
      {kind === "diesel" && <div className="diesel-toolbar-actions"><DashboardStandingDateRange label="Diesel Log" />
        <SmartSelect aria-label="Sort diesel records" value={sortOrder} onChange={event => setSortOrder(event.target.value as "newest" | "oldest")}>
          <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
        </SmartSelect></div>}
      </div>
      {kind === "diesel" && machine && <div className="machinery-register-filter" role="status">
        <span>Machine: <strong>{machineFor(machine)?.name || "Historical machine"}</strong></span>
        <button type="button" onClick={clearMachine}>Clear machine filter</button>
      </div>}
      {from && to && from > to && (
        <p className="error-message">
          {outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}
        </p>
      )}
      <Table
        key={`${search}-${from}-${to}-${machine}-${selectedType}-${material}-${sortOrder}`}
        className={kind === "machines" ? "machinery-records-table" : kind === "diesel" ? "diesel-record-table" : kind === "transactions" ? "tracking-record-table material-record-table" : "tracking-record-table"}
        showAdditionalFields={!(["machines", "diesel"] as Kind[]).includes(kind)}
        footerOutside={kind === "machines" || kind === "diesel"}
        recordNoun={kind === "machines" ? "machine" : "record"}
        rows={rows}
        recordList={{
          totalCount: viewableRecordCount(scopedRows, minimumDate),
          periodCount: periodRows.length,
          onClear: () => { setSearch(""); setArea(""); if (machine) clearMachine(); setTypeFilter({ projectId, type: "" }); setMaterial(""); },
          onChangePeriod: ["diesel", "labour", "transactions"].includes(kind) ? openReportingPeriodSelector : undefined,
        }}
        columns={columns}
        mobileCard={kind === "diesel" ? (row) => {
          const entry = row as DieselLog;
          const machineName = machineFor(entry.machineId);
          return <CompactRecordCard
            title={machineName?.name ?? "Unknown machine"}
            date={displayDate(entry.date)}
            fields={[
              { label: "Quantity", value: `${number(entry.litres)} L` },
              { label: "Amount", value: dieselAmount(entry) === null ? "—" : money(dieselAmount(entry)!) },
            ]}
            actions={<Button type="button" variant="secondary" onClick={() => setView(entry)}>View</Button>}
          />;
        } : (row) => {
          if (kind === "machines") {
            const entry = row as Machine;
          return <CompactRecordCard title={entry.name} date={<Badge className="machine-status-badge">{entry.status}</Badge>}
              fields={[{ label: trackingFieldLabel(display, "Identification"), value: entry.identification || "—" }, { label: "Meter unit", value: entry.meterUnit || "—" }, { label: trackingFieldLabel(display, "Machine type"), value: entry.type }]}
              extra={<TrackingRecordValues record={entry} />} actions={<Button type="button" variant="secondary" aria-label={`View ${entry.name}`} onClick={() => setView(entry)}>View</Button>} />;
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
            {kind === "machines" ? "Add machine" : kind === "diesel" ? "Add record" : `Add ${singular}`}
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
          title={kind === "diesel" ? `${editing === "new" ? "Add" : "Edit"} record` : `${editing === "new" ? "Add" : "Edit"} ${singular}`}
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
        <RecordDetails row={view} db={db} onClose={() => setView(null)}
          actions={kind === "machines" && writable ? <>
            <Button type="button" variant="secondary" onClick={() => { setEditing(view); setView(null); }}>Edit machine</Button>
            <Button type="button" variant="danger" onClick={() => { setDeleting(view); setView(null); }}>Delete machine</Button>
          </> : kind === "diesel" && writable && !detailWindow.locked ? <>
            <Button type="button" variant="secondary" onClick={() => { setEditing(view); setView(null); }}>Edit record</Button>
            <Button type="button" variant="danger" onClick={() => { setDeleting(view); setView(null); }}>Delete record</Button>
          </> : undefined} />
      )}
    </div>
  );
}
