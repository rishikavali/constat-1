"use client";

import { DateInput } from "./date-input";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { replaceRegisterQuery, useRegisterNavigation } from "./register-navigation";
import { ListChecks, Plus } from "lucide-react";
import { toast } from "sonner";
import { businessDay, entryWindowLocked } from "@/lib/entry-edit-window";
import { displayDate, inRange, number } from "@/lib/format";
import { newId } from "@/lib/id";
import { canWrite } from "@/lib/permissions";
import { machineIdentity, machineRegisterValue, machineTypeField, type MachineRegisterValues } from "@/lib/machine-register";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { validateVersionedValues, type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import {
  MACHINERY_USAGE_METRIC, calculatedMeterUsage, machineryUsageDrafts, machineryUsageEntries,
  machineryUsageValues, machineryUsageUnitIsLocked, previousMachineryClosing,
  machineryUsageUnitLabel as unitLabel, recordedMachineryUsage, savedMachineryUsageUnit,
  type MachineryUsageDraft, type MachineryUsageUnit,
} from "@/lib/machinery-usage";
import { FieldValidationError } from "@/lib/schema-fields";
import { meterUsageGap } from "../../shared/machinery-calculations";
import { meterPhotoLabels, meterPhotoSlots, type MeterPhotos, type MeterPhotoSlot } from "../../shared/machinery-meter-photos";
import { useStore } from "./store";
import { DashboardStandingDateRange, openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { RecordTimestamps } from "./record-view-actions";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { useReportEntryLink } from "./report-entry-link";
import { DailyBatchEntry } from "./daily-batch-entry";
import { SmartSelect } from "./smart-select";
import { useDailyMachineryFleet } from "./use-daily-machinery-fleet";
import { useSiteMachineRecords } from "./use-site-machine-records";
import { MachineIdentity, machineTypeColumn } from "./machine-register-columns";
import { PhotoUpload } from "./photo-upload";
import { AttachmentViewer, RecordAttachment } from "./record-attachment";
import { Badge, Button, Confirm, Field, focusInvalidField, Modal, ModalDismiss, SearchInput, Table } from "./ui";

type DaySheet = { id: string; date: string; rows: ReturnType<typeof machineryUsageEntries>; focusRecordId?: string };
const quantityLabel = (value?: string) => value?.trim() && Number.isFinite(Number(value)) ? number(Number(value), 6) : "—";
const blankRow = (): MachineryUsageDraft => ({ machineId: "", machineName: "", status: "Used", method: "Meter readings",
  unit: "", configuredUnit: "", opening: "", closing: "", quantity: "", remarks: "" });
const usageText = (row: VersionedTrackingEntry) => {
  const usage = recordedMachineryUsage(row);
  return usage ? `${number(usage.quantity, 6)} ${unitLabel(usage.unit) || "—"}` : row.values.status === "Used" ? "—" : row.values.status;
};

function useMachineryUsageRecords(projectId: string) {
  const { db } = useStore();
  return useMemo(() => {
    const entries = machineryUsageEntries(db, projectId);
    const days = new Map<string, DaySheet>();
    for (const row of entries) {
      const existing = days.get(row.date);
      days.set(row.date, { id: row.date, date: row.date, rows: [...(existing?.rows ?? []), row] });
    }
    return { entries, sheets: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)) };
  }, [db, projectId]);
}

export function DailyMachineryUsagePage({ projectId }: { projectId: string }) {
  const { db, role, readOnly, trackingMetricIds, deleteOperationalRecord } = useStore();
  const searchParams = useSearchParams();
  const request = useReportEntryLink(projectId);
  const machineId = searchParams.get("machineId") ?? "";
  const clearMachine = () => replaceRegisterQuery(params => params.delete("machineId"));
  const { search, setSearch, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId, "viewDate", ["entry"]);
  const linkedEntryId = searchParams.get("entry");
  const closeView = closeDetail;
  const fleet = useDailyMachineryFleet(projectId);
  const machines = useSiteMachineRecords(projectId);
  const fleetById = useMemo(() => new Map(fleet.machines.map(machine => [machine.id, machine])), [fleet.machines]);
  const machineFor = (id: string): MachineRegisterValues | undefined => machines.get(id)?.values ?? fleetById.get(id);
  const machineType = (id: string) => machineRegisterValue(machines.get(id)?.values, "type");
  const config = defaultMetricConfiguration(db, projectId, MACHINERY_USAGE_METRIC);
  const { from, to, period, setPeriod, minimumDate } = useReportingPeriod();
  useEffect(() => { if (!searchParams.get("period") && period.preset === "Today") setPeriod({ preset: "All time" }); }, [period.preset, searchParams, setPeriod]);
  const [batch, setBatch] = useState(false);
  const [editing, setEditing] = useState<{ sheet?: DaySheet; focusMachineId?: string } | null>(null);
  const [deleting, setDeleting] = useState<VersionedTrackingEntry | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const { entries, sheets } = useMachineryUsageRecords(projectId);
  const selectedSheet = detailId && (!minimumDate || detailId >= minimumDate)
    ? sheets.find(sheet => sheet.date === detailId) : undefined;
  const view = selectedSheet && (!linkedEntryId || selectedSheet.rows.some(row => row.id === linkedEntryId))
    ? { ...selectedSheet, focusRecordId: linkedEntryId ?? undefined } : undefined;
  const focusedRecord = view?.rows.find(row => row.id === view.focusRecordId) ??
    (view?.rows.length === 1 ? view.rows[0] : undefined);
  const viewWindow = useEntryWindow(focusedRecord ?? view?.rows[0]);
  const allowedToEdit = !readOnly && canWrite(role, "defaultTrackingEntries") &&
    (trackingMetricIds === null || trackingMetricIds.includes(MACHINERY_USAGE_METRIC));
  const canDelete = (row: VersionedTrackingEntry) => allowedToEdit && row.projectId === projectId &&
    (!viewWindow.employee || !entryWindowLocked(row, viewWindow.now));
  const openDelete = (row: VersionedTrackingEntry) => {
    setDeleteError("");
    setDeleting(row);
  };
  async function removeUsage() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      if (!canDelete(deleting)) throw new Error("This usage record is read-only.");
      await deleteOperationalRecord("defaultTrackingEntries", deleting.id);
      setDeleting(null);
      closeView();
      toast.success("Usage record deleted.");
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete this usage record. Try again.");
    } finally {
      setDeleteBusy(false);
    }
  }
  const visible = sheets.filter(sheet => inRange(sheet.date, from, to));
  const searchTerm = search.trim().toLowerCase();
  const machineSearch = ({ values }: VersionedTrackingEntry) =>
    [machineIdentity(machineFor(values.machineId), values.machineName).name,
      values.machineName, machines.get(values.machineId)?.values.type, values.remarks];
  const currentName = (record: VersionedTrackingEntry) => machineIdentity(machineFor(record.values.machineId), record.values.machineName).name;
  const periodUsedRows = visible.flatMap(sheet => sheet.rows.filter(row => row.values.status === "Used")
    .map(record => ({ id: record.id, sheet, record })));
  const usedRows = periodUsedRows.filter(row => (!machineId || row.record.values.machineId === machineId) &&
    (!searchTerm || [...machineSearch(row.record), displayDate(row.sheet.date)]
      .join(" ").toLowerCase().includes(searchTerm)))
    .sort((a, b) => b.sheet.date.localeCompare(a.sheet.date) ||
      currentName(a.record).localeCompare(currentName(b.record)) ||
      a.id.localeCompare(b.id));
  const otherDays = visible.filter(sheet => !sheet.rows.some(row => row.values.status === "Used" && (!machineId || row.values.machineId === machineId)) &&
    (!machineId || sheet.rows.some(row => row.values.machineId === machineId)) &&
    (!searchTerm || [displayDate(sheet.date), ...sheet.rows.flatMap(machineSearch)]
      .join(" ").toLowerCase().includes(searchTerm)));
  const totalUsedCount = entries.filter(row => row.values.status === "Used").length;
  const linkedMachineName = machineFor(machineId)?.name ??
    entries.find(row => row.values.machineId === machineId)?.values.machineName ?? "Unavailable machine";
  const filters = `${machineId}:${from}:${to}:${search}`;
  const recordUsage = allowedToEdit && <Button onClick={() => setEditing({})}>
    <Plus size={16} aria-hidden="true" /><span>Record one machine</span>
  </Button>;
  return <div className="daily-machinery-page machinery-register">
    <RegisterHeader title={config.name} description="View and record machine usage for this site."
      dateControl={<DashboardStandingDateRange label="Machinery Usage" />} />
    <RegisterToolbar search={<SearchInput value={search} onChange={setSearch} placeholder="Search records…" />}
      secondaryActions={allowedToEdit && <Button variant="secondary" onClick={() => setBatch(true)}>
        <ListChecks size={15} aria-hidden="true" /><span>Record multiple machines</span>
      </Button>}
      action={recordUsage} />
    {machineId && <div className="machinery-register-filter" role="status">
      <span>Machine: <strong>{linkedMachineName}</strong></span>
      <button type="button" onClick={clearMachine}>Clear machine filter</button>
    </div>}
    {detailId && !view && <p className="info-note" role="status">
      This usage record is unavailable. <button className="text-link" type="button" onClick={closeView}>Dismiss</button>
    </p>}
    <Table register key={filters} className="machinery-usage-records-table machinery-register-table work-value-table" rows={usedRows} showAdditionalFields={false}
      rowView={{ label: row => `View ${currentName(row.record)} usage on ${displayDate(row.sheet.date)}`,
        open: row => openDetail(row.sheet.date, { entry: row.record.id }) }}
      recordList={totalUsedCount || !sheets.length ? { totalCount: totalUsedCount, history: { scope, filters },
        periodCount: periodUsedRows.length, onClear: () => { setSearch(""); if (machineId) clearMachine(); },
        onChangePeriod: openReportingPeriodSelector } : undefined} columns={[
      { title: "Sl. No.", className: "work-serial", render: (_row, index) => index + 1 },
      { title: "Date", className: "machine-date-column", render: row => displayDate(row.sheet.date) },
      { title: "Machine", className: "machine-name-column", render: row => <MachineIdentity
        machine={machineFor(row.record.values.machineId)} recordedName={row.record.values.machineName} /> },
      machineTypeColumn((row: { record: VersionedTrackingEntry }) => machines.get(row.record.values.machineId)?.values),
      { title: "Opening meter", className: "numeric-column", render: row => quantityLabel(row.record.values.opening) },
      { title: "Closing meter", className: "numeric-column", render: row => quantityLabel(row.record.values.closing) },
      { title: "Usage", className: "numeric-column", render: row => {
        const usage = recordedMachineryUsage(row.record);
        return usage ? <span className="machinery-register-measure"><strong>{number(usage.quantity, 6)}</strong>{" "}
          <span className="work-unit">{unitLabel(usage.unit) || "—"}</span></span> : "—";
      } },
    ]}
      action={!sheets.length && allowedToEdit && <Button variant="secondary" onClick={() => setEditing({})}>Record first usage</Button>}
      empty={sheets.length ? "No machines used in this period." : "No machinery usage yet."} />
    {otherDays.length > 0 && <details className="machinery-usage-other-days">
      <summary>Recorded days with no machines marked used ({otherDays.length})</summary>
      <ul>{otherDays.map(sheet => <li key={sheet.id}><button type="button" onClick={() => openDetail(sheet.date)}>
        {displayDate(sheet.date)} · View day</button></li>)}</ul>
    </details>}
    {batch && allowedToEdit && <MachineryUsageBatch projectId={projectId} fleet={fleet} machineType={machineType} onClose={() => setBatch(false)} />}
    {view && <Modal open title={`${config.name} · ${displayDate(view.date)}`} description={null} onBeforeClose={() => !deleting} onClose={closeView} className="machinery-usage-modal">
      <MachineUsageReadOnly projectId={projectId} date={view.date} recordId={view.focusRecordId} machineFor={machineFor} machineType={machineType}
        showDelete={!view.focusRecordId && view.rows.length > 1 ? canDelete : undefined} onDelete={openDelete} />
      <RecordTimestamps record={focusedRecord} />
      <div className="form-actions machinery-usage-detail-footer">
        {focusedRecord && canDelete(focusedRecord) && <Button type="button" variant="secondary" className="machinery-usage-delete"
          onClick={() => openDelete(focusedRecord)}>Delete record</Button>}
        <Button variant="secondary" onClick={closeView}>Close</Button>
        {allowedToEdit && !viewWindow.locked && <Button onClick={() => { closeView(); setEditing({ sheet: view, focusMachineId: focusedRecord?.values.machineId ?? view.rows.find(row => row.values.status === "Used")?.values.machineId ?? view.rows[0]?.values.machineId }); }}>Edit record</Button>}</div>
    </Modal>}
    <Confirm open={!!deleting} title={deleting ? `Delete usage for ${currentName(deleting)} on ${displayDate(deleting.date)}?` : "Delete usage?"}
      description="This permanently removes the selected usage record." confirmLabel="Delete record" busy={deleteBusy}
      details={deleteError && <p className="form-error" role="alert">{deleteError}</p>}
      onConfirm={() => void removeUsage()} onClose={() => { if (!deleteBusy) setDeleting(null); }} />
    {allowedToEdit && (editing || request.date) && <MachineUsageForm key={`${projectId}:${editing?.sheet?.date ?? "new"}`} projectId={projectId}
      initialDate={request.date ?? undefined} sheet={editing?.sheet} focusMachineId={editing?.focusMachineId} sheets={sheets} fleet={fleet} machineType={machineType}
      onClose={() => { setEditing(null); request.dismiss(); }}
      onOpenExisting={sheet => { setEditing(null); request.dismiss(); openDetail(sheet.date, sheet.focusRecordId ? { entry: sheet.focusRecordId } : undefined); }} />}
  </div>;
}

function MachineUsageReadOnly({ projectId, date, recordId, machineFor, machineType, showDelete, onDelete }: {
  projectId: string; date: string; recordId?: string; showDelete?: (record: VersionedTrackingEntry) => boolean;
  machineFor: (id: string) => MachineRegisterValues | undefined;
  machineType: (id: string) => string;
  onDelete: (record: VersionedTrackingEntry) => void;
}) {
  const { db } = useStore();
  // Saved entries supply the historical label, readings and units for the day.
  const rows = machineryUsageDrafts(db, projectId, date, []).filter(row => row.saved && (!recordId || row.saved.id === recordId));
  const method = (row: MachineryUsageDraft) => row.status === "Used" && row.saved ? row.method === "Meter readings"
    ? `${quantityLabel(row.opening)} → ${quantityLabel(row.closing)} ${unitLabel(savedMachineryUsageUnit(row.saved)) || "—"}`
    : "Direct entry" : "—";
  const deleteAction = (row: MachineryUsageDraft) => row.saved && showDelete?.(row.saved)
    ? <Button type="button" variant="secondary" aria-label={`Delete usage for ${machineIdentity(machineFor(row.machineId), row.machineName).name}`}
      onClick={() => onDelete(row.saved!)}>Delete record</Button> : null;
  const showActions = rows.some(row => row.saved && showDelete?.(row.saved));
  return <><div className="machinery-usage-scroll"><table className="workspace-table machinery-usage-table"><thead><tr>
    <th>Machine</th><th>{machineTypeField.title}</th><th>Status</th><th className="numeric-column">Usage</th><th>Method / readings</th><th>Remarks</th>
    {showActions && <th scope="col" className="table-action-column">Actions</th>}
  </tr></thead><tbody>{rows.map(row => <tr key={row.machineId}><td><MachineIdentity machine={machineFor(row.machineId)} recordedName={row.machineName} /></td><td>{machineType(row.machineId)}</td>
    <td>{row.saved ? <Badge>{row.status}</Badge> : row.status}</td>
    <td className="numeric-column">{row.saved ? usageText(row.saved) : "—"}</td>
    <td>{method(row)}{row.saved && <RecordedMeterNote configured={machineFor(row.machineId)?.meterUnit} recorded={savedMachineryUsageUnit(row.saved)} />}
      <SavedMeterDetails row={row} projectId={projectId} date={date} /></td><td>{row.remarks || "—"}</td>{showActions && <td className="table-action-column">{deleteAction(row)}</td>}</tr>)}</tbody></table></div>
    <div className="machinery-usage-view-cards">{rows.map(row => <div className="machinery-usage-view-card" key={row.machineId}>
      <strong><MachineIdentity machine={machineFor(row.machineId)} recordedName={row.machineName} /></strong><small className="machine-type-caption">{machineTypeField.title}: {machineType(row.machineId)}</small>
      <span>{row.saved ? <Badge>{row.status}</Badge> : row.status}{row.saved && row.status === "Used" ? ` · ${usageText(row.saved)}` : ""}</span>
      {row.status === "Used" && <small>{method(row)}</small>}
      {row.saved && <RecordedMeterNote configured={machineFor(row.machineId)?.meterUnit} recorded={savedMachineryUsageUnit(row.saved)} />}
      <SavedMeterDetails row={row} projectId={projectId} date={date} />
      {row.remarks && <p>{row.remarks}</p>}
      {deleteAction(row)}
    </div>)}</div></>;
}

function RecordedMeterNote({ configured, recorded }: { configured?: string; recorded: string }) {
  return configured && recorded && configured !== recorded ? <small className="machine-recorded-name">
    Recorded in {unitLabel(recorded)}. Current meter unit: {unitLabel(configured)}.
  </small> : null;
}

function useMachineryHistory(projectId: string) {
  const { db, mode, cloudDomains, selection } = useStore();
  const history = cloudDomains.customTracking;
  return mode === "demo" || mode === "supabase" && history.projectId === projectId && history.organizationId === selection.companyId &&
    !history.loading && !history.error ? db : undefined;
}

type PreviousReading = ReturnType<typeof previousMachineryClosing>;

function MeterAdvisory({ opening, previous }: { opening: string; previous: PreviousReading }) {
  if (!previous) return null;
  const gap = meterUsageGap(opening, previous.closing, previous.unit);
  if (!gap) return null;
  return <p className="hint machinery-previous-reading" role="status">{gap.kind === "unreported"
    ? <>Unreported usage: <strong>{number(gap.quantity, 6)} {unitLabel(previous.unit)}</strong></>
    : "Check meter reading"}</p>;
}

function PreviousMeterReading({ previous, onUseReading }: { previous: PreviousReading; onUseReading: (reading: string) => void }) {
  if (!previous) return null;
  return <div className="machinery-meter-tools">
    <p className="hint machinery-previous-reading">Previous: <strong>{number(previous.closing, 6)} {unitLabel(previous.unit)}</strong>
      {" · "}{displayDate(previous.date)}</p>
    <button type="button" className="machinery-use-previous" onClick={() => onUseReading(previous.closingText ?? String(previous.closing))}>Use previous closing</button>
  </div>;
}

function SavedMeterDetails({ row, projectId, date }: { row: MachineryUsageDraft; projectId: string; date: string }) {
  const history = useMachineryHistory(projectId);
  const previous = row.method === "Meter readings" && row.status === "Used" && history && row.saved
    ? previousMachineryClosing(history, projectId, row.machineId, date, savedMachineryUsageUnit(row.saved)) : null;
  return <><MeterAdvisory opening={row.opening} previous={previous} />
    {meterPhotoSlots.map(slot => {
      const path = row.saved?.meterPhotos?.[slot];
      return path && <RecordAttachment key={slot} path={path} title={meterPhotoLabels[slot]} label={meterPhotoLabels[slot]} />;
    })}</>;
}

function MeterPhotoControl({ slot, value, change, preparing }: {
  slot: MeterPhotoSlot; value?: string; change: (value: string) => void; preparing: (busy: boolean) => void;
}) {
  const [preview, setPreview] = useState(false);
  const title = meterPhotoLabels[slot];
  return <details className="machinery-meter-photo" open={value ? true : undefined}>
    <summary>{title}</summary>
    <PhotoUpload label={title} value={value ?? ""} onChange={change} onBusyChange={preparing} optional camera />
    {value && <Button type="button" variant="secondary" onClick={() => setPreview(true)}>Preview {title.toLowerCase()}</Button>}
    {value && preview && <AttachmentViewer path={value} title={title} onClose={() => setPreview(false)} />}
  </details>;
}

function changeMeterPhoto(photos: MeterPhotos | undefined, slot: MeterPhotoSlot, value: string) {
  const next = { ...photos };
  if (value) next[slot] = value;
  else delete next[slot];
  return next;
}

export function MachineUsageRecordingDialog({ projectId, date, onClose, onSaved, onOpenExisting }: {
  projectId: string; date: string; onClose: () => void; onSaved: () => void;
  onOpenExisting: (sheet: DaySheet) => void;
}) {
  const { sheets } = useMachineryUsageRecords(projectId);
  const fleet = useDailyMachineryFleet(projectId);
  const machines = useSiteMachineRecords(projectId);
  return <MachineUsageForm projectId={projectId} initialDate={date} sheets={sheets} fleet={fleet}
    machineType={id => machineRegisterValue(machines.get(id)?.values, "type")}
    onClose={onClose} onSaved={onSaved} onOpenExisting={onOpenExisting} />;
}

function MachineUsageForm({ projectId, sheet, focusMachineId, initialDate, sheets, fleet, machineType, onClose, onSaved, onOpenExisting }: {
  projectId: string; sheet?: DaySheet; focusMachineId?: string; initialDate?: string; sheets: DaySheet[]; fleet: ReturnType<typeof useDailyMachineryFleet>;
  machineType: (id: string) => string;
  onClose: () => void; onSaved?: () => void; onOpenExisting: (sheet: DaySheet) => void;
}) {
  const { db, mode, saveOperationalRecord, refreshCloudDomain } = useStore();
  const history = useMachineryHistory(projectId);
  const definition = defaultMetricConfiguration(db, projectId, MACHINERY_USAGE_METRIC);
  const [openedDate] = useState(() => sheet?.date ?? initialDate ?? businessDay());
  const [date, setDate] = useState(openedDate);
  const machines = fleet.machines;
  const fleetUnavailable = fleet.loading || Boolean(fleet.error);
  const available = useMemo(() => machineryUsageDrafts(db, projectId, date, machines), [db, projectId, date, machines]);
  const [editedDraft, setDraft] = useState<MachineryUsageDraft | null>(null);
  const initialDraft = sheet ? available.find(row => row.saved && row.machineId === focusMachineId)
    ?? available.find(row => row.saved) ?? blankRow() : blankRow();
  const draft = editedDraft ?? initialDraft;
  const changed = date !== openedDate || draft.machineId !== initialDraft.machineId ||
    draft.unit !== initialDraft.unit || draft.opening !== initialDraft.opening || draft.closing !== initialDraft.closing || draft.meterPhotos !== undefined;
  const [error, setError] = useState<Error | null>(null);
  const [saving, setSaving] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const pendingId = useRef(newId());
  const submitting = useRef(false);
  const openingRef = useRef<HTMLInputElement>(null);
  const entryWindow = useEntryWindow(draft.saved);
  const duplicate = !sheet && draft.saved;
  const duplicateSheet = duplicate ? sheets.find(row => row.date === date) : undefined;
  const previous = history ? previousMachineryClosing(history, projectId, draft.machineId, date, draft.unit) : null;
  const meterPhotos = draft.meterPhotos ?? draft.saved?.meterPhotos;
  const meterUsage = calculatedMeterUsage(draft.opening, draft.closing);
  const invalidClosing = draft.opening.trim() && draft.closing.trim() &&
    Number.isFinite(Number(draft.opening)) && Number.isFinite(Number(draft.closing)) &&
    Number(draft.closing) < Number(draft.opening);
  const fieldError = error instanceof FieldValidationError && ["unit", "opening", "closing"].includes(error.fieldId) ? error : undefined;
  const errorFor = (fieldId: string) => fieldError?.fieldId === fieldId ? fieldError.message : undefined;
  const update = (changes: Partial<MachineryUsageDraft>) => {
    setDraft(current => ({ ...(current ?? initialDraft), ...changes }));
    setError(null);
  };
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || fleetUnavailable || preparing) return;
    const form = event.currentTarget;
    setError(null);
    try {
      entryWindow.check(date);
      if (!draft.machineId) throw new Error("Select a machine.");
      if (duplicate) throw new Error("This machine already has a record for this date. Open its saved entry to edit it.");
      const values = { ...draft.saved?.values, ...machineryUsageValues({ ...draft, status: "Used", method: "Meter readings" }, date) };
      validateVersionedValues(draft.saved?.definition ?? definition, values);
      const now = new Date().toISOString();
      const record: VersionedTrackingEntry = {
        id: draft.saved?.id ?? pendingId.current, projectId, metricId: MACHINERY_USAGE_METRIC,
        definition: draft.saved?.definition ?? definition, date, values,
        meterPhotos: draft.meterPhotos,
        createdAt: draft.saved?.createdAt ?? now, updatedAt: now,
      };
      submitting.current = true;
      setSaving(true);
      await saveOperationalRecord("defaultTrackingEntries", record);
      toast.success("Machinery usage saved.");
      (onSaved ?? onClose)();
      if (mode === "supabase" && !onSaved) refreshCloudDomain("customTracking");
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error("Could not save usage."));
      if (cause instanceof FieldValidationError) focusInvalidField(form);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }
  return <Modal open title={sheet ? "Edit usage" : "Record usage"} description="* Required"
    onClose={onClose} onBeforeClose={() => !submitting.current && !preparing} hasUnsavedChanges={changed} className="machinery-entry-modal"
    initialFocusRef={focusMachineId ? openingRef : undefined}>
    {fleetUnavailable ? <>
      {fleet.loading
        ? <p className="hint" role="status">Loading the site fleet…</p>
        : <p className="info-note" role="alert">The site fleet could not be loaded. {fleet.error}</p>}
      <div className="form-actions">
        <ModalDismiss><Button type="button" variant="secondary">Cancel</Button></ModalDismiss>
        {fleet.error && <Button type="button" onClick={fleet.retry}>Retry</Button>}
      </div>
    </> : <form onSubmit={save} className="record-form machinery-entry-form">
      <EntryWindowNotice record={draft.saved} date={date} />
      <fieldset className="machinery-entry-fields entry-window-fields" disabled={saving || preparing}>
        <Field label="Date" required><DateInput value={date} required {...entryWindow.dateProps} readOnly={!!sheet || entryWindow.dateProps.readOnly}
          onChange={day => { setDate(day); setDraft(blankRow()); pendingId.current = newId(); setError(null); }} /></Field>
        <div className="machine-selection-field"><Field label="Machine" required><SmartSelect value={draft.machineId} disabled={!!sheet}
          onChange={event => {
            const selected = available.find(machine => machine.machineId === event.target.value);
            setDraft(selected ? { ...selected, status: "Used", method: "Meter readings" } : blankRow());
            pendingId.current = newId(); setError(null);
          }}><option value="">Select machine</option>
          {machines.filter(machine => machine.status === "Active" || machine.id === draft.machineId)
            .map(machine => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
          {draft.machineId && !machines.some(machine => machine.id === draft.machineId) &&
            <option value={draft.machineId}>{draft.machineName}</option>}
        </SmartSelect></Field>
        {draft.machineId && <small className="machine-type-caption" aria-live="polite">{machineTypeField.title}: {machineType(draft.machineId)}</small>}
        </div>
        {draft.machineId && !machineryUsageUnitIsLocked(draft) && <Field className="machinery-entry-unit" label="Meter unit" required error={errorFor("unit")}>
          <SmartSelect value={draft.unit} onChange={event => update({ unit: event.target.value as MachineryUsageUnit })}>
            <option value="">Select unit</option><option value="Hours">Hours</option><option value="Kilometres">Kilometres</option>
          </SmartSelect></Field>}
        <div className="machinery-meter-field"><Field label={`Opening meter${draft.unit ? ` (${unitLabel(draft.unit)})` : ""}`} required error={errorFor("opening")}>
          <input ref={openingRef} type="number" min="0" step="any" inputMode="decimal" value={draft.opening}
            onChange={event => update({ opening: event.target.value, method: "Meter readings" })} /></Field>
          <PreviousMeterReading previous={previous} onUseReading={opening => update({ opening })} />
        </div>
        <div className="machinery-meter-field"><Field label={`Closing meter${draft.unit ? ` (${unitLabel(draft.unit)})` : ""}`} required
          error={errorFor("closing") ?? (invalidClosing ? "Closing meter must be greater than or equal to opening meter." : undefined)}>
          <input type="number" min="0" step="any" inputMode="decimal" value={draft.closing}
            onChange={event => update({ closing: event.target.value, method: "Meter readings" })} />
        </Field>{draft.machineId && !duplicate && <MeterPhotoControl slot="closingPhoto" value={meterPhotos?.closingPhoto}
          change={value => update({ meterPhotos: changeMeterPhoto(meterPhotos, "closingPhoto", value) })} preparing={setPreparing} />}</div>
      </fieldset>
      <MeterAdvisory opening={draft.opening} previous={previous} />
      {draft.saved && <>{machineIdentity(machines.find(machine => machine.id === draft.machineId), draft.machineName).recordedName &&
        <small className="machine-recorded-name">Recorded as {draft.machineName}</small>}
        <RecordedMeterNote configured={draft.configuredUnit} recorded={savedMachineryUsageUnit(draft.saved)} /></>}
      {duplicate && <div className="machinery-entry-duplicate" role="alert">This machine already has a record for {displayDate(date)}.
        {duplicateSheet && <button type="button" onClick={() => onOpenExisting({ ...duplicateSheet,
          focusRecordId: duplicateSheet.rows.find(row => row.values.machineId === draft.machineId)?.id })}>View existing record</button>}</div>}
      {draft.saved?.values.method === "Direct entry" && <p className="hint">Saved direct usage: {usageText(draft.saved)}. Enter meter readings to replace it.</p>}
      {!machines.some(machine => machine.status === "Active") && !sheet && <p className="hint">No active machines. Add machines in Machinery before recording usage.</p>}
      <div className="machinery-form-result" aria-live="polite"><strong>Calculated usage</strong>
        <output>{meterUsage === null || !draft.unit ? "—" : `${number(meterUsage, 6)} ${unitLabel(draft.unit)}`}</output></div>
      {error && !fieldError && <p className="form-error" role="alert">{error.message}</p>}
      <div className="form-actions"><ModalDismiss><Button type="button" variant="secondary" disabled={saving || preparing}>Cancel</Button></ModalDismiss>
        <Button type="submit" disabled={saving || preparing || !!duplicate || !draft.machineId || entryWindow.isDateLocked(date)}>{saving ? "Saving…" : sheet ? "Save changes" : "Save usage"}</Button></div>
    </form>}
  </Modal>;
}

type BatchMeter = Pick<MachineryUsageDraft, "opening" | "closing" | "unit" | "meterPhotos">;

function MachineryUsageBatch({ projectId, fleet, machineType, onClose }: {
  projectId: string; fleet: ReturnType<typeof useDailyMachineryFleet>; machineType: (id: string) => string; onClose: () => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const history = useMachineryHistory(projectId);
  const [preparing, setPreparing] = useState(false);
  const definition = defaultMetricConfiguration(db, projectId, MACHINERY_USAGE_METRIC);
  const activeIds = new Set(fleet.machines.filter(machine => machine.status === "Active").map(machine => machine.id));
  return <DailyBatchEntry title="Record daily machinery usage" onClose={onClose} empty="No active machines for this site." preparing={preparing}
    unavailable={fleet.loading ? <p className="hint" role="status">Loading the site fleet…</p> :
      fleet.error ? <div className="info-note" role="alert"><p>{fleet.error}</p>
        <Button type="button" variant="secondary" onClick={fleet.retry}>Retry</Button></div> : undefined}
    candidates={date => machineryUsageDrafts(db, projectId, date, fleet.machines)
      .filter(row => activeIds.has(row.machineId) || row.saved)
      .map(row => ({ id: row.machineId, label: machineIdentity(fleet.machines.find(machine => machine.id === row.machineId), row.machineName).name,
        description: `${machineTypeField.title}: ${machineType(row.machineId)}`, row, date, readOnly: !!row.saved,
        existing: row.saved ? `Already recorded · ${usageText(row.saved)}` : undefined }))}
    selected={(draft: BatchMeter) => !!(draft.opening || draft.closing || Object.keys(draft.meterPhotos ?? {}).length)}
    renderFields={({ row, date }, entered, change) => {
      const draft = entered ?? { opening: "", closing: "", unit: row.configuredUnit };
      const result = calculatedMeterUsage(draft.opening, draft.closing);
      const previous = history ? previousMachineryClosing(history, projectId, row.machineId, date, draft.unit) : null;
      const unit = draft.unit ? ` (${unitLabel(draft.unit)})` : "";
      return <>
        {!row.configuredUnit && <Field label={`Meter unit for ${row.machineName}`}><SmartSelect value={draft.unit}
          onChange={event => change({ ...draft, unit: event.target.value as MachineryUsageUnit })}>
          <option value="">Choose meter unit</option><option>Hours</option><option>Kilometres</option>
        </SmartSelect></Field>}
        <div className="daily-batch-meters">
          <div className="machinery-meter-field"><Field label={`Opening meter${unit}`}><input type="number" min="0" step="any" inputMode="decimal" value={draft.opening}
            onChange={event => change({ ...draft, opening: event.target.value })} /></Field>
            <PreviousMeterReading previous={previous} onUseReading={opening => change({ ...draft, opening })} />
          </div>
          <div className="machinery-meter-field"><Field label={`Closing meter${unit}`}><input type="number" min="0" step="any" inputMode="decimal" value={draft.closing}
            onChange={event => change({ ...draft, closing: event.target.value })} /></Field>
            <MeterPhotoControl slot="closingPhoto" value={draft.meterPhotos?.closingPhoto}
              change={value => change({ ...draft, meterPhotos: changeMeterPhoto(draft.meterPhotos, "closingPhoto", value) })} preparing={setPreparing} />
          </div>
        </div>
        <MeterAdvisory opening={draft.opening} previous={previous} />
        <p className="hint" aria-live="polite">Calculated usage · {result === null || !draft.unit ? "—" : `${number(result, 6)} ${unitLabel(draft.unit)}`}</p>
      </>;
    }}
    prepare={({ row }, draft, date, id) => {
      const values = machineryUsageValues({ ...row, ...draft, method: "Meter readings", status: "Used" }, date);
      validateVersionedValues(definition, values);
      const stamp = new Date().toISOString();
      return () => saveOperationalRecord("defaultTrackingEntries", { id, projectId, metricId: MACHINERY_USAGE_METRIC,
        definition, date, values, meterPhotos: draft.meterPhotos, createdAt: stamp, updatedAt: stamp });
    }} />;
}
