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
import { useReportingPeriod } from "./reporting-period";
import { CompactRecordPeriod } from "./compact-record-period";
import { CompactRecordActions } from "./compact-record-actions";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { SmartSelect } from "./smart-select";
import { useDailyMachineryFleet } from "./use-daily-machinery-fleet";
import { Button, Field, Modal, PageHeading, Table } from "./ui";
import { versionedEntryFromRow } from "@/lib/supabase/operations";

type DaySheet = { id: string; date: string; rows: ReturnType<typeof machineryUsageEntries> };
const unitLabel = (unit: string) => unit === "Hours" ? "h" : unit === "Kilometres" ? "km" : unit;
const usageText = (row: { values: Record<string, string> }) => row.values.status !== "Used" ? row.values.status :
  `${number(Number(row.values.quantity))} ${unitLabel(row.values.unit)}`;

export function DailyMachineryUsagePage({ projectId }: { projectId: string }) {
  const { db, role, readOnly, trackingMetricIds } = useStore();
  const fleet = useDailyMachineryFleet(projectId);
  const config = defaultMetricConfiguration(db, projectId, MACHINERY_USAGE_METRIC);
  const { from, to } = useReportingPeriod();
  const [view, setView] = useState<DaySheet | null>(null);
  const [editing, setEditing] = useState<DaySheet | "new" | null>(null);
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
  useEffect(() => {
    if (linkedDateHandled.current) return;
    const requested = new URLSearchParams(window.location.search).get("viewDate");
    if (!requested || !/^\d{4}-\d{2}-\d{2}$/.test(requested) || fleet.loading || fleet.error) return;
    linkedDateHandled.current = true;
    const sheet = sheets.find(row => row.date === requested);
    if (sheet) queueMicrotask(() => setView(sheet));
  }, [fleet.loading, fleet.error, sheets]);
  const actions = (sheet: DaySheet) => <CompactRecordActions name={`machinery usage for ${displayDate(sheet.date)}`}
    record={sheet.rows[0]} onView={() => setView(sheet)} onEdit={allowedToEdit ? () => setEditing(sheet) : undefined} />;
  if (fleet.loading || fleet.error) return <div className="daily-machinery-page">
    <PageHeading title={config.name} description={config.description} />
    {fleet.loading ? <p className="hint" role="status">Loading the site fleet…</p> :
      <div className="info-note" role="alert"><p>The site fleet could not be loaded. {fleet.error}</p>
        <Button variant="secondary" onClick={fleet.retry}>Retry</Button></div>}
  </div>;
  return <div className="daily-machinery-page">
    <PageHeading title={config.name} description={config.description || "Record the whole fleet for each day. Unmarked machines remain not recorded."}
      action={allowedToEdit ? <Button onClick={() => setEditing("new")}>Add daily sheet</Button> : undefined} />
    <CompactRecordPeriod />
    <Table rows={visible} columns={[
      { title: "Date", render: sheet => displayDate(sheet.date) },
      { title: "Machines marked", render: sheet => `${sheet.rows.filter(row => row.values.status === "Used" || row.values.status === "Not used").length}` },
      { title: "Used", render: sheet => `${sheet.rows.filter(row => row.values.status === "Used").length}` },
      { title: "Actions", render: actions },
    ]} mobileCard={sheet => <div className="machinery-day-card"><strong>{displayDate(sheet.date)}</strong>
      <span>{sheet.rows.filter(row => row.values.status === "Used").length} used · {sheet.rows.filter(row => row.values.status === "Not used").length} not used</span>{actions(sheet)}</div>}
      empty={sheets.length ? "No machinery usage in this period." : "No machinery usage yet."} />
    {view && <Modal open title={`${config.name} · ${displayDate(view.date)}`} onClose={() => setView(null)} className="machinery-usage-modal">
      <MachineUsageReadOnly projectId={projectId} date={view.date} fleet={fleet.machines} />
      <div className="form-actions"><Button variant="secondary" onClick={() => setView(null)}>Close</Button>
        {allowedToEdit && !viewWindow.locked && <Button onClick={() => { setView(null); setEditing(view); }}>Edit</Button>}</div>
    </Modal>}
    {editing && <MachineUsageForm key={`${projectId}:${editing === "new" ? "new" : editing.date}`} projectId={projectId}
      sheet={editing === "new" ? undefined : editing} sheets={sheets} fleet={fleet.machines} onClose={() => setEditing(null)}
      onOpenExisting={sheet => { setEditing(null); setView(sheet); }} />}
  </div>;
}

function MachineUsageReadOnly({ projectId, date, fleet }: { projectId: string; date: string; fleet: MachineryUsageMachine[] }) {
  const { db } = useStore();
  const rows = machineryUsageDrafts(db, projectId, date, fleet);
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

function MachineUsageForm({ projectId, sheet, sheets, fleet, onClose, onOpenExisting }: {
  projectId: string; sheet?: DaySheet; sheets: DaySheet[]; fleet: MachineryUsageMachine[];
  onClose: () => void; onOpenExisting: (sheet: DaySheet) => void;
}) {
  const { db, mode, supabase, selection, saveOperationalRecord, refreshCloudDomain } = useStore();
  const definition = defaultMetricConfiguration(db, projectId, MACHINERY_USAGE_METRIC);
  const entryWindow = useEntryWindow(sheet?.rows[0]);
  const [date, setDate] = useState(sheet?.date ?? businessDay());
  const [drafts, setDrafts] = useState(() => machineryUsageDrafts(db, projectId, sheet?.date ?? businessDay(), fleet));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [ownedDate, setOwnedDate] = useState("");
  const pendingIds = useRef(new Map<string, string>());
  const existing = !sheet && ownedDate !== date ? sheets.find(row => row.date === date) : undefined;
  const close = (refresh = false) => {
    if (saving && !refresh) return;
    onClose();
    if (mode === "supabase" && (refresh || ownedDate)) refreshCloudDomain("customTracking");
  };
  const update = (machineId: string, changes: Partial<MachineryUsageDraft>) => {
    setDrafts(rows => rows.map(row => row.machineId === machineId ? { ...row, ...changes } : row));
    setError("");
  };
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    let completed = 0;
    try {
      entryWindow.check(date);
      if (existing) throw new Error(`A sheet already exists for ${displayDate(date)}. Open it to edit.`);
      const changed = pendingMachineryUsageDrafts(drafts, date);
      if (!changed.length) throw new Error("Mark at least one machine as Used or Not used, or change a saved entry.");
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
  return <Modal open title={sheet ? `Edit usage · ${displayDate(date)}` : "Add machinery usage"} onClose={() => close()}
    onBeforeClose={() => !saving} className="machinery-usage-modal"
    description="Mark only the machines with a known status. Other machines stay Not recorded.">
    <form onSubmit={save} className="record-form machinery-usage-form">
      <EntryWindowNotice record={sheet?.rows[0]} date={date} />
      <Field label="Date" required><input type="date" value={date} required readOnly={!!sheet || !!ownedDate} disabled={!!ownedDate}
        {...(sheet || ownedDate ? {} : entryWindow.dateProps)}
        onChange={event => { const next = event.target.value; setDate(next); pendingIds.current.clear(); setDrafts(machineryUsageDrafts(db, projectId, next, fleet)); setError(""); }} /></Field>
      {existing && <div className="info-note" role="alert"><p>A sheet already exists for {displayDate(date)}.</p>
        <Button type="button" variant="secondary" onClick={() => onOpenExisting(existing)}>View existing sheet</Button></div>}
      {drafts.length ? <div className="machinery-usage-list">{drafts.map((row, index) => <div className="machinery-usage-row" key={row.machineId}>
        <div className="machinery-usage-row-head"><strong>{index + 1}. {row.machineName}</strong>{row.saved && <small>Saved entry</small>}</div>
        <div className="machinery-usage-row-fields">
          <Field label="Status"><SmartSelect aria-label={`${row.machineName} usage status`} value={row.status}
            onChange={event => update(row.machineId, { status: event.target.value as MachineryUsageDraft["status"] })}>
            <option>Not recorded</option><option>Used</option><option>Not used</option></SmartSelect></Field>
          {row.status === "Used" && <>
            <Field label="Method"><SmartSelect aria-label={`${row.machineName} entry method`} value={row.method}
              onChange={event => update(row.machineId, { method: event.target.value as MachineryUsageDraft["method"] })}>
              <option>Meter readings</option><option>Direct entry</option></SmartSelect></Field>
            <Field label="Unit" required><SmartSelect aria-label={`${row.machineName} meter unit`} value={row.unit}
              disabled={machineryUsageUnitIsLocked(row)}
              onChange={event => update(row.machineId, { unit: event.target.value as MachineryUsageUnit })}>
              <option value="">Choose unit</option><option value="Hours">Hours</option><option value="Kilometres">Kilometres</option></SmartSelect></Field>
            {row.method === "Meter readings" ? <><Field label="Opening reading" required><input aria-label={`${row.machineName} opening reading`} type="number" min="0" step="any" value={row.opening}
              onChange={event => update(row.machineId, { opening: event.target.value })} /></Field>
              <Field label="Closing reading" required><input aria-label={`${row.machineName} closing reading`} type="number" min="0" step="any" value={row.closing}
                onChange={event => update(row.machineId, { closing: event.target.value })} /></Field>
              {row.opening !== "" && row.closing !== "" && Number(row.closing) >= Number(row.opening) &&
                <p className="machinery-usage-calculation">Usage: {number(Math.round((Number(row.closing) - Number(row.opening)) * 1_000_000) / 1_000_000)} {unitLabel(row.unit)}</p>}
              {row.opening !== "" && row.closing !== "" && Number(row.closing) < Number(row.opening) &&
                <p className="form-error">Closing is below opening. Choose Direct entry if the meter was replaced.</p>}</> :
              <Field label={`Usage (${row.unit ? unitLabel(row.unit) : "choose unit"})`} required><input aria-label={`${row.machineName} direct usage`} type="number" min="0" step="any" value={row.quantity}
                onChange={event => update(row.machineId, { quantity: event.target.value })} /></Field>}
          </>}
          <Field label="Remarks"><input aria-label={`${row.machineName} remarks`} value={row.remarks} maxLength={2000}
            onChange={event => update(row.machineId, { remarks: event.target.value })} /></Field>
        </div>
      </div>)}</div> : <p className="hint">No active machines. Add machines in Machinery before recording usage.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" onClick={() => close()} disabled={saving}>Cancel</Button>
        <Button type="submit" disabled={saving || !!existing || !drafts.length}>{saving ? "Saving…" : "Save sheet"}</Button></div>
    </form>
  </Modal>;
}
