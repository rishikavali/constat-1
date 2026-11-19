"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { businessDay } from "@/lib/entry-edit-window";
import { displayDate, inRange, number } from "@/lib/format";
import { newId } from "@/lib/id";
import { canWrite } from "@/lib/permissions";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { validateVersionedValues, type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import {
  MACHINERY_USAGE_METRIC, acknowledgeMachineryUsageEntry, machineryUsageDrafts, machineryUsageEntries,
  machineryUsageValues, machineryUsageUnitIsLocked, pendingMachineryUsageDrafts,
  type MachineryUsageDraft, type MachineryUsageMachine, type MachineryUsageUnit,
} from "@/lib/machinery-usage";
import { useStore } from "./store";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { WorkspaceHeaderControls } from "./overview-header";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { SmartSelect } from "./smart-select";
import { useDailyMachineryFleet } from "./use-daily-machinery-fleet";
import { Button, Field, Modal, PageHeading, SearchInput, Table } from "./ui";
import { CompactRecordCard } from "./compact-record-card";
import { versionedEntryFromRow } from "@/lib/supabase/operations";

type DaySheet = { id: string; date: string; rows: ReturnType<typeof machineryUsageEntries> };
const unitLabel = (unit: string) => unit === "Hours" ? "h" : unit === "Kilometres" ? "km" : unit;
const quantityLabel = (value: string) => value !== "" && Number.isFinite(Number(value)) ? number(Number(value)) : "—";
const blankRow = (): MachineryUsageDraft => ({ machineId: "", machineName: "", status: "Used", method: "Direct entry",
  unit: "", configuredUnit: "", opening: "", closing: "", quantity: "", remarks: "" });
const untouchedBlankRow = (row: MachineryUsageDraft) => !row.machineId && !row.unit &&
  !row.quantity.trim() && !row.opening.trim() && !row.closing.trim() && !row.remarks.trim();
const usageText = (row: { values: Record<string, string> }) => row.values.status !== "Used" ? row.values.status :
  `${quantityLabel(row.values.quantity)} ${unitLabel(row.values.unit)}`.trim();

export function DailyMachineryUsagePage({ projectId }: { projectId: string }) {
  const { db, role, readOnly, trackingMetricIds } = useStore();
  const fleet = useDailyMachineryFleet(projectId);
  const config = defaultMetricConfiguration(db, projectId, MACHINERY_USAGE_METRIC);
  const { from, to } = useReportingPeriod();
  const [view, setView] = useState<DaySheet | null>(null);
  const [editing, setEditing] = useState<{ sheet?: DaySheet; focusMachineId?: string } | null>(null);
  const [search, setSearch] = useState("");
  const [machineFilter, setMachineFilter] = useState("");
  const linkedDateHandled = useRef(false);
  const viewWindow = useEntryWindow(view?.rows[0]);
  const allowedToEdit = !readOnly && canWrite(role, "defaultTrackingEntries") &&
    (trackingMetricIds === null || trackingMetricIds.includes(MACHINERY_USAGE_METRIC));
  const sheets = useMemo(() => {
    const days = new Map<string, DaySheet>();
    for (const row of machineryUsageEntries(db, projectId)) {
      const existing = days.get(row.date);
      days.set(row.date, { id: row.date, date: row.date, rows: [...(existing?.rows ?? []), row] });
    }
    return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [db, projectId]);
  const visible = sheets.filter(sheet => inRange(sheet.date, from, to));
  const periodUsedRows = visible.flatMap(sheet => sheet.rows.filter(row => row.values.status === "Used")
    .sort((a, b) => (a.values.machineName || "").localeCompare(b.values.machineName || ""))
    .map(record => ({ id: record.id, sheet, record })));
  const machineChoices = [...new Map(machineryUsageEntries(db, projectId)
    .filter(row => row.values.machineId)
    .map(row => [row.values.machineId, row.values.machineName || "Historical machine"])
  ).entries()];
  for (const machine of fleet.machines) if (!machineChoices.some(([id]) => id === machine.id)) machineChoices.push([machine.id, machine.name]);
  machineChoices.sort((a, b) => a[1].localeCompare(b[1]));
  const usedRows = periodUsedRows.filter(row => (!machineFilter || row.record.values.machineId === machineFilter) &&
    (!search || [row.record.values.machineName, row.record.values.remarks, displayDate(row.sheet.date)]
      .join(" ").toLowerCase().includes(search.trim().toLowerCase())));
  const canEditRow = (row: (typeof usedRows)[number]) => allowedToEdit && !viewWindow.isDateLocked(row.sheet.date);
  const otherDays = visible.filter(sheet => !sheet.rows.some(row => row.values.status === "Used") &&
    (!machineFilter || sheet.rows.some(row => row.values.machineId === machineFilter)) &&
    (!search || [displayDate(sheet.date), ...sheet.rows.flatMap(row => [row.values.machineName, row.values.remarks])]
      .join(" ").toLowerCase().includes(search.trim().toLowerCase())));
  const totalUsedCount = machineryUsageEntries(db, projectId).filter(row => row.values.status === "Used").length;
  useEffect(() => {
    if (linkedDateHandled.current) return;
    const requested = new URLSearchParams(window.location.search).get("viewDate");
    if (!requested || !/^\d{4}-\d{2}-\d{2}$/.test(requested) || fleet.loading || fleet.error) return;
    linkedDateHandled.current = true;
    const sheet = sheets.find(row => row.date === requested);
    if (sheet) queueMicrotask(() => setView(sheet));
  }, [fleet.loading, fleet.error, sheets]);
  if (fleet.loading || fleet.error) return <div className="daily-machinery-page">
    <PageHeading title={config.name} description={config.description} />
    {fleet.loading ? <p className="hint" role="status">Loading the site fleet…</p> :
      <div className="info-note" role="alert"><p>The site fleet could not be loaded. {fleet.error}</p>
        <Button variant="secondary" onClick={fleet.retry}>Retry</Button></div>}
  </div>;
  return <div className="daily-machinery-page">
    <PageHeading title={config.name} description={config.description || "Record machine usage by date."}
      action={<WorkspaceHeaderControls action={allowedToEdit ? <Button onClick={() => setEditing({})}>Record usage</Button> : undefined} />} />
    <div className="filters compact-record-filters machinery-usage-filters">
      <SearchInput value={search} onChange={setSearch} placeholder="Search usage records…" />
      <SmartSelect aria-label="Filter machine" value={machineFilter} onChange={event => setMachineFilter(event.target.value)}>
        <option value="">All machines</option>
        {machineChoices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </SmartSelect>
    </div>
    <Table className="machinery-usage-records-table" rows={usedRows} showAdditionalFields={false}
      recordList={totalUsedCount ? { totalCount: totalUsedCount,
        periodCount: periodUsedRows.length, onClear: () => { setSearch(""); setMachineFilter(""); },
        onChangePeriod: openReportingPeriodSelector } : undefined} columns={[
      { title: "Date", render: row => <button type="button" className="machinery-usage-day-link" onClick={() => setView(row.sheet)}
        aria-label={`View machinery usage for ${displayDate(row.sheet.date)}`}>{displayDate(row.sheet.date)}</button> },
      { title: "Machine", render: row => <button type="button" className="machinery-usage-day-link" onClick={() => setView(row.sheet)}
        aria-label={`View ${row.record.values.machineName || "machine"} usage on ${displayDate(row.sheet.date)}`}>
        {row.record.values.machineName || "Historical machine"}</button> },
      { title: "Usage", className: "numeric-column", render: row => <span className="machinery-usage-amount"><strong>{quantityLabel(row.record.values.quantity)}</strong> <span>{unitLabel(row.record.values.unit) || "—"}</span></span> },
      { title: "Actions", render: row => <div className="machinery-usage-actions">
        <Button type="button" variant="secondary" onClick={() => setView(row.sheet)} aria-label={`View ${row.record.values.machineName || "machine"} usage on ${displayDate(row.sheet.date)}`}>View</Button>
        {canEditRow(row) && <Button type="button" variant="secondary" className="machinery-usage-edit"
          aria-label={`Edit ${row.record.values.machineName || "machine"} usage on ${displayDate(row.sheet.date)}`}
          onClick={() => setEditing({ sheet: row.sheet, focusMachineId: row.record.values.machineId })}>Edit</Button>}
      </div> },
    ]} mobileCard={row => <CompactRecordCard title={row.record.values.machineName || "Historical machine"}
      date={displayDate(row.sheet.date)} fields={[{ label: "Usage", value: usageText(row.record) }]}
      actions={<div className="machinery-usage-actions"><Button type="button" variant="secondary" aria-label={`View ${row.record.values.machineName || "machine"} usage on ${displayDate(row.sheet.date)}`} onClick={() => setView(row.sheet)}>View</Button>
        {canEditRow(row) && <Button type="button" variant="secondary" aria-label={`Edit ${row.record.values.machineName || "machine"} usage on ${displayDate(row.sheet.date)}`} onClick={() => setEditing({ sheet: row.sheet, focusMachineId: row.record.values.machineId })}>Edit</Button>}</div>} />}
      empty={sheets.length ? "No machines used in this period." : "No machinery usage yet."} />
    {otherDays.length > 0 && <details className="machinery-usage-other-days">
      <summary>Recorded days with no machines marked used ({otherDays.length})</summary>
      <ul>{otherDays.map(sheet => <li key={sheet.id}><button type="button" onClick={() => setView(sheet)}>
        {displayDate(sheet.date)} · View day</button></li>)}</ul>
    </details>}
    {view && <Modal open title={`${config.name} · ${displayDate(view.date)}`} onClose={() => setView(null)} className="machinery-usage-modal">
      <MachineUsageReadOnly projectId={projectId} date={view.date} fleet={fleet.machines} />
      <div className="form-actions"><Button variant="secondary" onClick={() => setView(null)}>Close</Button>
        {allowedToEdit && !viewWindow.locked && <Button onClick={() => { setView(null); setEditing({ sheet: view }); }}>Edit</Button>}</div>
    </Modal>}
    {editing && <MachineUsageForm key={`${projectId}:${editing.sheet?.date ?? "new"}`} projectId={projectId}
      sheet={editing.sheet} focusMachineId={editing.focusMachineId} sheets={sheets} fleet={fleet.machines} onClose={() => setEditing(null)}
      onOpenExisting={sheet => { setEditing(null); setView(sheet); }} />}
  </div>;
}

function MachineUsageReadOnly({ projectId, date, fleet }: { projectId: string; date: string; fleet: MachineryUsageMachine[] }) {
  const { db } = useStore();
  const rows = machineryUsageDrafts(db, projectId, date, fleet).filter(row => row.saved);
  const method = (row: MachineryUsageDraft) => row.status === "Used" ? row.method === "Meter readings" ? `${row.opening} → ${row.closing} ${unitLabel(row.unit)}` : "Direct entry" : "—";
  return <><div className="machinery-usage-scroll"><table className="machinery-usage-table"><thead><tr>
    <th>Machine</th><th>Status</th><th>Usage</th><th>Method / readings</th><th>Remarks</th>
  </tr></thead><tbody>{rows.map(row => <tr key={row.machineId}><td>{row.machineName}</td><td>{row.status}</td>
    <td>{row.saved ? usageText(row.saved) : "—"}</td>
    <td>{method(row)}</td><td>{row.remarks || "—"}</td></tr>)}</tbody></table></div>
    <div className="machinery-usage-view-cards">{rows.map(row => <div className="machinery-usage-view-card" key={row.machineId}>
      <strong>{row.machineName}</strong><span>{row.status}{row.saved && row.status === "Used" ? ` · ${usageText(row.saved)}` : ""}</span>
      {row.status === "Used" && <small>{method(row)}</small>}{row.remarks && <p>{row.remarks}</p>}
    </div>)}</div></>;
}

function MachineUsageForm({ projectId, sheet, focusMachineId, sheets, fleet, onClose, onOpenExisting }: {
  projectId: string; sheet?: DaySheet; focusMachineId?: string; sheets: DaySheet[]; fleet: MachineryUsageMachine[];
  onClose: () => void; onOpenExisting: (sheet: DaySheet) => void;
}) {
  const { db, mode, supabase, selection, saveOperationalRecord, refreshCloudDomain } = useStore();
  const definition = defaultMetricConfiguration(db, projectId, MACHINERY_USAGE_METRIC);
  const entryWindow = useEntryWindow(sheet?.rows[0]);
  const [date, setDate] = useState(sheet?.date ?? businessDay());
  const available = useMemo(() => machineryUsageDrafts(db, projectId, date, fleet), [db, projectId, date, fleet]);
  const [drafts, setDrafts] = useState<MachineryUsageDraft[]>(() => sheet
    ? machineryUsageDrafts(db, projectId, sheet.date, fleet).filter(row => row.saved)
    : fleet.some(machine => machine.status === "Active") ? [blankRow()] : []);
  const [notesOpen, setNotesOpen] = useState<Set<string>>(() => new Set(drafts.filter(row => row.remarks).map(row => row.machineId)));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [ownedDate, setOwnedDate] = useState("");
  const pendingIds = useRef(new Map<string, string>());
  const focusedInputRef = useRef<HTMLInputElement>(null);
  const blankPickerRef = useRef<HTMLSelectElement>(null);
  const focusBlankOnRender = useRef(false);
  useEffect(() => {
    if (!focusBlankOnRender.current) return;
    focusBlankOnRender.current = false;
    blankPickerRef.current?.focus();
  }, [drafts]);
  const selectedMachineIds = new Set(drafts.map(row => row.machineId).filter(Boolean));
  const activeMachinesRemaining = fleet.some(machine => machine.status === "Active" && !selectedMachineIds.has(machine.id));
  const hasRecordableChanges = drafts.some(row => {
    if (!row.machineId) return false;
    if (!row.saved) return true;
    try { return pendingMachineryUsageDrafts([row], date).length > 0; }
    catch { return true; }
  });
  const existing = !sheet && ownedDate !== date ? sheets.find(row => row.date === date) : undefined;
  const close = (refresh = false) => {
    if (saving && !refresh) return;
    onClose();
    if (mode === "supabase" && (refresh || ownedDate)) refreshCloudDomain("customTracking");
  };
  const update = (index: number, changes: Partial<MachineryUsageDraft>) => {
    setDrafts(rows => rows.map((row, at) => at === index ? { ...row, ...changes } : row));
    setError("");
  };
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    let completed = 0;
    try {
      entryWindow.check(date);
      if (existing) throw new Error(`A sheet already exists for ${displayDate(date)}. Open it to edit.`);
      const recordableDrafts = drafts.filter(row => !untouchedBlankRow(row));
      if (recordableDrafts.some(row => !row.machineId)) throw new Error("Select a machine or remove the unfinished row before saving.");
      const changed = pendingMachineryUsageDrafts(recordableDrafts, date);
      if (!changed.length) throw new Error("Choose a machine and enter usage, or change a saved entry.");
      const prepared = changed.map(row => {
        const values = { ...row.saved?.values, ...machineryUsageValues(row, date) };
        validateVersionedValues(row.saved?.definition ?? definition, values);
        return { row, values };
      });
      setSaving(true);
      for (const { row, values } of prepared) {
        const now = new Date().toISOString();
        const id = row.saved?.id ?? pendingIds.current.get(row.machineId) ?? newId();
        pendingIds.current.set(row.machineId, id);
        const record: VersionedTrackingEntry = {
          id, projectId, metricId: MACHINERY_USAGE_METRIC,
          definition: row.saved?.definition ?? definition, date, values,
          createdAt: row.saved?.createdAt ?? now, updatedAt: now,
        };
        let saved = record;
        try {
          await saveOperationalRecord("defaultTrackingEntries", record);
        } catch (cause) {
          if (mode !== "supabase" || selection.projectId !== projectId) throw cause;
          // A connection may fail after the server committed this row. Reconcile
          // its stable ID before retrying so the same machine cannot be inserted twice.
          const result = await supabase.from("default_tracking_entries").select("*")
            .eq("id", id).eq("organization_id", selection.companyId).eq("project_id", projectId)
            .eq("metric_id", MACHINERY_USAGE_METRIC).maybeSingle();
          const stored = result.data?.field_values;
          const matches = stored && typeof stored === "object" && !Array.isArray(stored) &&
            Object.keys(stored).length === Object.keys(values).length &&
            Object.entries(values).every(([key, value]) => (stored as Record<string, unknown>)[key] === value);
          if (!matches || !result.data) throw cause;
          saved = versionedEntryFromRow(result.data);
        }
        setDrafts(current => acknowledgeMachineryUsageEntry(current, saved));
        setOwnedDate(date);
        completed++;
      }
      toast.success("Machinery usage saved.");
      close(true);
    } catch (cause) {
      setError(`${completed ? `${completed} machine ${completed === 1 ? "entry was" : "entries were"} saved. ` : ""}${cause instanceof Error ? cause.message : "Could not save the sheet."}`);
    } finally { setSaving(false); }
  }
  return <Modal open title={sheet ? "Edit usage" : "Record usage"} onClose={() => close()}
    onBeforeClose={() => !saving} className="machinery-usage-modal" initialFocusRef={focusMachineId ? focusedInputRef : undefined}>
    <form onSubmit={save} className="record-form machinery-usage-form">
      <EntryWindowNotice record={sheet?.rows[0]} date={date} />
      <Field label="Date" required><input type="date" value={date} required readOnly={!!sheet || !!ownedDate} disabled={!!ownedDate}
        {...(sheet || ownedDate ? {} : entryWindow.dateProps)}
        onChange={event => { const next = event.target.value; setDate(next); pendingIds.current.clear(); setDrafts(fleet.some(machine => machine.status === "Active") ? [blankRow()] : []); setNotesOpen(new Set()); setError(""); }} /></Field>
      {existing && <div className="info-note" role="alert"><p>A sheet already exists for {displayDate(date)}.</p>
        <Button type="button" variant="secondary" onClick={() => onOpenExisting(existing)}>View existing day</Button></div>}
      <div className="machinery-usage-list">{drafts.map((row, index) => {
        const selectedIds = new Set(drafts.map(item => item.machineId).filter(Boolean));
        const meterUsage = row.opening !== "" && row.closing !== "" && Number(row.closing) >= Number(row.opening)
          ? Math.round((Number(row.closing) - Number(row.opening)) * 1_000_000) / 1_000_000 : null;
        return <div className="machinery-usage-row" key={`${row.saved?.id || row.machineId || "new"}:${index}`}>
          <div className="machinery-usage-primary">
            <Field label="Select machine" required><SmartSelect ref={!row.machineId ? blankPickerRef : undefined} aria-label={`Machine ${index + 1}`} value={row.machineId}
              disabled={!!row.saved} onChange={event => {
                const selected = available.find(machine => machine.machineId === event.target.value);
                update(index, selected ? { ...selected, status: "Used", method: "Direct entry" } : blankRow());
              }}><option value="">Select machine</option>
              {row.saved && !fleet.some(machine => machine.id === row.machineId && machine.status === "Active") &&
                <option value={row.machineId}>{row.machineName}</option>}
              {fleet.filter(machine => machine.status === "Active" && (!selectedIds.has(machine.id) || machine.id === row.machineId))
                .map(machine => <option key={machine.id} value={machine.id}>{machine.name}</option>)}</SmartSelect></Field>
            <Field label="Usage" required={row.status === "Used"}>{row.status !== "Used" ?
              <span className="machinery-usage-static">{row.status}</span> : row.method === "Meter readings" ?
                <output className="machinery-usage-static">{meterUsage === null ? "—" : number(meterUsage)}</output> :
                <input ref={row.machineId === focusMachineId ? focusedInputRef : undefined} aria-label={`${row.machineName || `Machine ${index + 1}`} usage`} type="number" min="0" step="any" value={row.quantity}
                  onChange={event => update(index, { quantity: event.target.value })} />}</Field>
            <Field label="Unit" required={row.status === "Used"}>{row.status !== "Used" ? <span className="machinery-usage-static">—</span> :
              machineryUsageUnitIsLocked(row) ? <span className="machinery-usage-static">{row.unit}</span> :
                <SmartSelect aria-label={`${row.machineName || `Machine ${index + 1}`} meter unit`} value={row.unit}
                  onChange={event => update(index, { unit: event.target.value as MachineryUsageUnit })}>
                  <option value="">Select unit</option><option value="Hours">Hours</option><option value="Kilometres">Kilometres</option>
                </SmartSelect>}</Field>
          </div>
          {row.machineId && <><div className="machinery-usage-row-tools">
            {row.status === "Used" ? <><button type="button" onClick={() => update(index, { method: row.method === "Direct entry" ? "Meter readings" : "Direct entry" })}>
              {row.method === "Direct entry" ? "Use meter readings" : "Enter usage directly"}</button>
              <button type="button" onClick={() => update(index, { status: "Not used" })}>Mark not used</button></> :
              <button type="button" onClick={() => update(index, { status: "Used", method: "Direct entry" })}>Record usage</button>}
            <button type="button" onClick={() => setNotesOpen(current => new Set(current).add(row.machineId))}>
              {row.remarks ? "Edit note" : "Add note"}</button>
            {!row.saved && <button type="button" onClick={() => setDrafts(current => current.filter((_, at) => at !== index))}>Remove machine</button>}
          </div>
          {row.status === "Used" && row.method === "Meter readings" && <div className="machinery-usage-readings">
            <Field label="Opening" required><input ref={row.machineId === focusMachineId ? focusedInputRef : undefined} aria-label={`${row.machineName} opening reading`} type="number" min="0" step="any" value={row.opening}
              onChange={event => update(index, { opening: event.target.value })} /></Field>
            <Field label="Closing" required><input aria-label={`${row.machineName} closing reading`} type="number" min="0" step="any" value={row.closing}
              onChange={event => update(index, { closing: event.target.value })} /></Field>
            {meterUsage !== null && <p className="machinery-usage-calculation">{number(Number(row.opening))} → {number(Number(row.closing))} = {number(meterUsage)} {unitLabel(row.unit)}</p>}
            {row.opening !== "" && row.closing !== "" && Number(row.closing) < Number(row.opening) &&
              <p className="form-error">Closing is below opening. Choose direct entry if the meter was replaced.</p>}
          </div>}
          {(notesOpen.has(row.machineId) || !!row.remarks) && <Field label="Note"><textarea aria-label={`${row.machineName} note`} value={row.remarks} maxLength={2000}
            onChange={event => update(index, { remarks: event.target.value })} /></Field>}</>}
          {!row.machineId && <div className="machinery-usage-row-tools"><button type="button" onClick={() => setDrafts(current => current.filter((_, at) => at !== index))}>Remove machine</button></div>}
        </div>;
      })}</div>
      {activeMachinesRemaining && <Button type="button" variant="secondary" className="machinery-usage-add-machine"
        onClick={() => {
          if (drafts.some(row => !row.machineId)) { blankPickerRef.current?.focus(); return; }
          focusBlankOnRender.current = true;
          setDrafts(current => [...current, blankRow()]);
        }}>+ Add machine</Button>}
      {!fleet.some(machine => machine.status === "Active") && <p className="hint">No active machines. Add machines in Machinery before recording usage.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" onClick={() => close()} disabled={saving}>Cancel</Button>
        <Button type="submit" disabled={saving || !!existing || !hasRecordableChanges}>{saving ? "Saving…" : "Save usage"}</Button></div>
    </form>
  </Modal>;
}
