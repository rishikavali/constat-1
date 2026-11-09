"use client";

import { useMemo, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { ArrowDown, ArrowUp, MoreHorizontal, Plus, Settings2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { businessDay } from "@/lib/entry-edit-window";
import { displayDate, inRange } from "@/lib/format";
import { newId } from "@/lib/id";
import { canWrite } from "@/lib/permissions";
import { defaultExtraParameters, defaultMetricConfiguration, type TrackingValues } from "@/lib/default-tracking";
import { validateVersionedValues, type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import { useStore } from "./store";
import { useReportingPeriod } from "./reporting-period";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { Button, Field, Modal, PageHeading, SearchInput, Table } from "./ui";
import { CompactRecordPeriod } from "./compact-record-period";
import { CompactRecordActions } from "./compact-record-actions";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { useWorkLogTypes, type WorkLogType } from "./work-log-types";

type Kind = "work-log" | "daily-work-notes";
type WorkSheet = { id: string; date: string; lines: VersionedTrackingEntry[] };
type WorkDraft = { key: string; saved?: VersionedTrackingEntry; workTypeId?: string; values: TrackingValues };
const workLines = (entry: VersionedTrackingEntry) => (entry.values.works ?? "").split("\n").filter(Boolean);
export const sheetsFor = (entries: VersionedTrackingEntry[]): WorkSheet[] => {
  const days = new Map<string, VersionedTrackingEntry[]>();
  for (const row of entries) days.set(row.date, [...(days.get(row.date) ?? []), row]);
  return [...days].map(([date, lines]) => ({ id: date, date, lines: lines.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)) }))
    .toSorted((a, b) => b.date.localeCompare(a.date));
};
export const draftsFor = (date: string, entries: VersionedTrackingEntry[], types: WorkLogType[]): WorkDraft[] => {
  const saved = entries.filter(row => row.date === date).map(row => ({
    key: row.id, saved: row, workTypeId: row.workTypeId, values: { ...row.values },
  }));
  const savedTypes = new Set(saved.map(row => row.workTypeId));
  const fresh = types.filter(type => type.active && !savedTypes.has(type.id)).map(type => ({
    key: type.id, workTypeId: type.id,
    values: { date, description: type.description, unit: type.unit, quantity: "", remarks: "" },
  }));
  return [...saved, ...fresh];
};

export function WorkRecordsPage({ projectId, kind }: { projectId: string; kind: Kind }) {
  return kind === "work-log" ? <WorkLogPage projectId={projectId} /> : <WorkDiaryPage projectId={projectId} />;
}

function WorkLogPage({ projectId }: { projectId: string }) {
  const { db, role, readOnly, trackingMetricIds } = useStore();
  const config = defaultMetricConfiguration(db, projectId, "work-log");
  const { from, to } = useReportingPeriod();
  const { types, loading, error, save, move } = useWorkLogTypes(projectId);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<WorkSheet | null>(null);
  const [editing, setEditing] = useState<WorkSheet | "new" | null>(null);
  const [managing, setManaging] = useState(false);
  const canEdit = !readOnly && canWrite(role, "workLogs") &&
    (trackingMetricIds === null || trackingMetricIds.includes("work-log"));
  const canConfigure = !readOnly && role === "Super Admin";
  const entries = useMemo(() => db.defaultTrackingEntries.filter(row =>
    row.projectId === projectId && row.metricId === "work-log"), [db.defaultTrackingEntries, projectId]);
  const sheets = sheetsFor(entries);
  const visible = sheets.filter(sheet => inRange(sheet.date, from, to) &&
    (!query || sheet.lines.some(line => [line.values.description, line.values.unit, line.values.remarks]
      .some(value => (value ?? "").toLocaleLowerCase().includes(query.toLocaleLowerCase())))));
  const actions = (sheet: WorkSheet) => <CompactRecordActions
    name={`${config.name} for ${displayDate(sheet.date)}`} record={sheet.lines[0]}
    onView={() => setView(sheet)} onEdit={canEdit ? () => setEditing(sheet) : undefined} />;
  return <div className="work-records-page work-log-page">
    <PageHeading title={config.name} description={config.description}
      action={<div className="work-log-heading-actions">
        {canConfigure && <Button variant="secondary" onClick={() => setManaging(true)}>Manage work types</Button>}
        {canEdit && <Button disabled={loading || !types.some(type => type.active)} onClick={() => setEditing("new")}>
          <Plus size={16} />Add work entry</Button>}
        {canConfigure && <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger className="tracking-overview-menu-trigger" aria-label={`${config.name} actions`}>
            <MoreHorizontal size={17} aria-hidden="true" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="compact-record-menu" align="end" sideOffset={5} collisionPadding={8} aria-label={`${config.name} actions`}>
              <DropdownMenu.Item asChild>
                <Link href="/custom-tracking?group=Daily%20Work"><Settings2 size={15} aria-hidden="true" />Manage tracking metrics</Link>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>}
      </div>} />
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loading && !types.some(type => type.active) && <div className="panel work-log-setup-note">
      <strong>{types.length ? "No active work types" : "No work types yet"}</strong>
      <p>{canConfigure ? "Add or reactivate work types with descriptions and units before recording quantities." :
        "Ask a site administrator to set up active work types before recording quantities."}</p>
      {canConfigure && <Button variant="secondary" onClick={() => setManaging(true)}>Manage work types</Button>}
    </div>}
    <div className="work-record-filters"><SearchInput value={query} onChange={setQuery} placeholder="Search work entries" /><CompactRecordPeriod /></div>
    <Table className="work-records-table" rows={visible} empty={loading ? "Loading work types…" : "No work entries for this period."}
      columns={[
        { title: "Date", render: sheet => displayDate(sheet.date) },
        { title: "Work items", render: sheet => <span className="work-preview">{sheet.lines.map(line => line.values.description).join(" · ")}</span> },
        { title: "Actions", render: actions },
      ]}
      mobileCard={sheet => <div className="work-record-card"><strong>{displayDate(sheet.date)}</strong>
        <p>{sheet.lines.map(line => line.values.description).join(" · ")}</p>{actions(sheet)}</div>} />
    {view && <Modal open title={`${config.name} · ${displayDate(view.date)}`} description="Saved work sheet." className="work-entry-modal" onClose={() => setView(null)}>
      <WorkBoqSheet lines={view.lines} />
      <div className="form-actions"><Button variant="secondary" onClick={() => setView(null)}>Close</Button></div>
    </Modal>}
    {editing && <WorkLogForm key={editing === "new" ? `new:${projectId}` : `edit:${editing.date}`}
      projectId={projectId} entries={entries} types={types} sheet={editing === "new" ? undefined : editing}
      onClose={() => setEditing(null)} onViewExisting={sheet => { setEditing(null); setView(sheet); }}
      onEditExisting={sheet => setEditing(sheet)} />}
    {managing && <WorkTypeManager types={types} save={save} move={move} onClose={() => setManaging(false)} />}
  </div>;
}

function WorkBoqSheet({ lines }: { lines: VersionedTrackingEntry[] }) {
  return <><div className="work-boq-scroll"><table className="work-boq-table">
    <thead><tr><th scope="col">S.No.</th><th scope="col">Description of work</th><th scope="col">Quantity</th><th scope="col">Remarks</th></tr></thead>
    <tbody>{lines.map((line, index) => <tr key={line.id}><td>{index + 1}</td>
      <td>{line.values.description || "—"}</td>
      <td>{line.values.quantity !== undefined && line.values.quantity !== "" ? `${line.values.quantity} ${line.values.unit ?? ""}` : "—"}</td>
      <td>{line.values.remarks || "—"}</td></tr>)}</tbody>
  </table></div>{lines.map((line, index) => !!defaultExtraParameters(line.definition).length &&
    <dl className="details work-boq-extras" key={line.id}><div><dt>Work item</dt><dd>{index + 1} · {line.values.description}</dd></div>
      {defaultExtraParameters(line.definition).map(field => <div key={field.id}>
        <dt>{field.name}{field.unit ? ` (${field.unit})` : ""}</dt><dd>{line.values[field.id] || "—"}</dd>
      </div>)}</dl>)}</>;
}

function WorkLogForm({ projectId, entries, types, sheet, onClose, onViewExisting, onEditExisting }: {
  projectId: string; entries: VersionedTrackingEntry[]; types: WorkLogType[]; sheet?: WorkSheet;
  onClose: () => void; onViewExisting: (sheet: WorkSheet) => void; onEditExisting: (sheet: WorkSheet) => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const definition = defaultMetricConfiguration(db, projectId, "work-log");
  const entryWindow = useEntryWindow(sheet?.lines[0]);
  const [date, setDate] = useState(sheet?.date ?? businessDay());
  const [drafts, setDrafts] = useState(() => draftsFor(sheet?.date ?? businessDay(), entries, types));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [sheetId] = useState(() => sheet?.lines.find(row => row.workSheetId)?.workSheetId ?? newId());
  const existing = !sheet ? sheetsFor(entries).find(item => item.date === date) : undefined;
  const selected = drafts.filter(row => row.values.quantity !== "");
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    let completed = 0;
    try {
      entryWindow.check(date);
      if (existing) throw new Error("A work sheet already exists for this date. Open it instead.");
      if (drafts.some(row => row.saved && row.values.quantity === "")) throw new Error("A saved quantity cannot be left blank.");
      if (!selected.length) throw new Error("Enter a quantity for at least one work type. Zero is allowed.");
      for (const row of selected) validateVersionedValues(row.saved?.definition ?? definition, { ...row.values, date });
      setSaving(true);
      for (const row of selected) {
        const stamp = new Date().toISOString();
        await saveOperationalRecord("defaultTrackingEntries", {
          id: row.saved?.id ?? newId(), projectId, metricId: "work-log",
          workTypeId: row.workTypeId,
          workSheetId: row.saved ? row.saved.workSheetId : sheetId,
          definition: row.saved?.definition ?? definition,
          values: { ...row.values, date }, date,
          createdAt: row.saved?.createdAt ?? stamp, updatedAt: stamp,
        });
        completed++;
      }
      toast.success("Work sheet saved.");
      onClose();
    } catch (cause) {
      setError(`${completed ? `${completed} work item${completed === 1 ? " was" : "s were"} saved. ` : ""}${cause instanceof Error ? cause.message : "Could not save the sheet."}`);
    } finally { setSaving(false); }
  }
  return <Modal open title={sheet ? `Edit ${definition.name}` : "Add work entry"} className="work-entry-modal"
    description="Record quantities against configured work types for one date." onClose={onClose}>
    <form className="record-form work-entry-form" onSubmit={save}>
      <EntryWindowNotice record={sheet?.lines[0]} date={date} />
      <Field label="Date" required><input type="date" value={date} required readOnly={!!sheet}
        {...(sheet ? {} : entryWindow.dateProps)} onChange={event => {
          const next = event.target.value; setDate(next); setDrafts(draftsFor(next, entries, types)); setError("");
        }} /></Field>
      {existing && <div className="info-note" role="alert"><p>A work sheet already exists for {displayDate(date)}.</p>
        <Button type="button" variant="secondary" onClick={() => onViewExisting(existing)}>View existing sheet</Button>
        {!entryWindow.locked && !entryWindow.isDateLocked(date) && <Button type="button" variant="secondary" onClick={() => onEditExisting(existing)}>Edit existing sheet</Button>}
      </div>}
      <div className="work-boq-scroll"><table className="work-boq-table">
        <thead><tr><th scope="col">S.No.</th><th scope="col">Description of work</th><th scope="col">Quantity</th><th scope="col">Remarks</th></tr></thead>
        <tbody>{drafts.map((row, index) => <tr key={row.key}><td>{index + 1}</td>
          <td>{row.values.description}{row.saved && <small className="work-boq-history">Saved</small>}</td>
          <td><div className="work-boq-quantity"><input type="number" step="any" value={row.values.quantity ?? ""}
            aria-label={`Quantity for ${row.values.description}`}
            onChange={event => setDrafts(current => current.map(item => item.key === row.key
              ? { ...item, values: { ...item.values, quantity: event.target.value } } : item))} />
            <span>{row.values.unit}</span></div></td>
          <td><input value={row.values.remarks ?? ""} maxLength={2000} aria-label={`Remarks for ${row.values.description}`}
            onChange={event => setDrafts(current => current.map(item => item.key === row.key
              ? { ...item, values: { ...item.values, remarks: event.target.value } } : item))} /></td>
        </tr>)}</tbody>
      </table></div>
      {!drafts.length && <p className="muted">No active work types are available. Ask a site administrator to add one.</p>}
      {drafts.map(row => {
        const rowDefinition = row.saved?.definition ?? definition;
        return !!defaultExtraParameters(rowDefinition).length && <div key={row.key} className="work-boq-extras">
          <strong>Additional fields · {row.values.description}</strong>
          <DefaultTrackingFields config={rowDefinition} values={row.values}
            onChange={values => setDrafts(current => current.map(item => item.key === row.key ? { ...item, values } : item))}
            isNew={!row.saved} />
        </div>;
      })}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={saving || !!existing || !drafts.length || entryWindow.locked || entryWindow.isDateLocked(date)}>
          {saving ? "Saving…" : "Save work sheet"}</Button></div>
    </form>
  </Modal>;
}

function WorkTypeManager({ types, save, move, onClose }: {
  types: WorkLogType[]; save: ReturnType<typeof useWorkLogTypes>["save"];
  move: ReturnType<typeof useWorkLogTypes>["move"]; onClose: () => void;
}) {
  const [editing, setEditing] = useState<WorkLogType | null>(null);
  const [description, setDescription] = useState("");
  const [unit, setUnit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function choose(row: WorkLogType | null) {
    setEditing(row); setDescription(row?.description ?? ""); setUnit(row?.unit ?? ""); setError("");
  }
  async function commit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await save({ id: editing?.id, description, unit, active: editing?.active });
      toast.success(editing ? "Work type updated." : "Work type added."); choose(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save work type."); }
    finally { setBusy(false); }
  }
  async function action(run: () => Promise<void>, message: string) {
    setBusy(true); setError("");
    try { await run(); toast.success(message); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update work type."); }
    finally { setBusy(false); }
  }
  return <Modal open title="Manage work types" description="Set up reusable descriptions and units. Saved sheets retain their original wording and units."
    className="work-entry-modal" onClose={onClose}>
    <div className="work-type-list">{types.length ? types.map((row, index) => <div className="work-type-item" key={row.id}>
      <div><strong>{row.description}</strong><small>{row.unit} · {row.active ? "Active" : "Inactive"}</small></div>
      <div className="work-type-actions">
        <Button variant="secondary" aria-label={`Move ${row.description} up`} disabled={busy || index === 0}
          onClick={() => action(() => move(row.id, -1), "Work type order updated.")}><ArrowUp size={15} /></Button>
        <Button variant="secondary" aria-label={`Move ${row.description} down`} disabled={busy || index === types.length - 1}
          onClick={() => action(() => move(row.id, 1), "Work type order updated.")}><ArrowDown size={15} /></Button>
        <Button variant="secondary" disabled={busy} onClick={() => choose(row)}>Edit</Button>
        <Button variant="secondary" disabled={busy} onClick={() => action(
          () => save({ id: row.id, description: row.description, unit: row.unit, active: !row.active }),
          row.active ? "Work type deactivated." : "Work type reactivated.")}>{row.active ? "Deactivate" : "Activate"}</Button>
      </div>
    </div>) : <p>No work types yet.</p>}</div>
    <form className="record-form work-type-form" onSubmit={commit}>
      <strong>{editing ? "Edit work type" : "Add work type"}</strong>
      <Field label="Description of work" required><input value={description} required maxLength={2000}
        onChange={event => setDescription(event.target.value)} /></Field>
      <Field label="Unit" required><input value={unit} required maxLength={80} list="work-log-unit-suggestions"
        onChange={event => setUnit(event.target.value)} /></Field>
      <datalist id="work-log-unit-suggestions"><option value="m³" /><option value="m²" />
        <option value="metres" /><option value="tonnes" /><option value="numbers" /></datalist>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">{editing && <Button type="button" variant="secondary" onClick={() => choose(null)}>Cancel edit</Button>}
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : editing ? "Save work type" : "Add work type"}</Button>
        <Button type="button" variant="secondary" onClick={onClose}>Close</Button></div>
    </form>
  </Modal>;
}

function WorkDiaryPage({ projectId }: { projectId: string }) {
  const { db, role, readOnly, trackingMetricIds } = useStore();
  const config = defaultMetricConfiguration(db, projectId, "daily-work-notes");
  const { from, to } = useReportingPeriod();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<VersionedTrackingEntry | "new" | null>(null);
  const [view, setView] = useState<VersionedTrackingEntry | null>(null);
  const writable = !readOnly && canWrite(role, "workLogs") &&
    (trackingMetricIds === null || trackingMetricIds.includes("daily-work-notes"));
  const entries = useMemo(() => db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === "daily-work-notes"),
    [db.defaultTrackingEntries, projectId]);
  const visible = entries.filter(row => inRange(row.date, from, to) &&
    [row.values.works, row.values.remarks].some(value => (value ?? "").toLocaleLowerCase().includes(query.toLocaleLowerCase())))
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const actions = (row: VersionedTrackingEntry) => <CompactRecordActions
    name={`Work Diary for ${displayDate(row.date)}`} record={row}
    onView={() => setView(row)} onEdit={writable ? () => setEditing(row) : undefined} />;
  return <div className="work-records-page">
    <PageHeading title={config.name} description={config.description}
      action={writable ? <Button onClick={() => setEditing("new")}><Plus size={16} />Add daily note</Button> : undefined} />
    <div className="work-record-filters"><SearchInput value={query} onChange={setQuery} placeholder="Search daily notes" /><CompactRecordPeriod /></div>
    <Table className="work-records-table" rows={visible} empty="No daily notes for this period."
      columns={[
        { title: "Date", render: row => displayDate(row.date) },
        { title: "Works executed", render: row => <span className="work-preview">{workLines(row).slice(0, 2).join(" · ") || "—"}</span> },
        { title: "Actions", render: actions },
      ]}
      mobileCard={row => <div className="work-record-card"><strong>{displayDate(row.date)}</strong>
        <p>{workLines(row).slice(0, 2).join(" · ")}</p>{actions(row)}</div>} />
    {view && <Modal open title={`Work Diary · ${displayDate(view.date)}`} description="Saved record details." onClose={() => setView(null)}>
      <dl className="details"><div><dt>Date</dt><dd>{displayDate(view.date)}</dd></div>
        <div><dt>Works executed</dt><dd><ol className="work-note-lines">{workLines(view).map((line, i) => <li key={i}>{line}</li>)}</ol></dd></div>
        <div><dt>General remarks</dt><dd>{view.values.remarks || "—"}</dd></div>
        {defaultExtraParameters(view.definition).map(field => <div key={field.id}><dt>{field.name}{field.unit ? ` (${field.unit})` : ""}</dt><dd>{view.values[field.id] || "—"}</dd></div>)}
      </dl><div className="form-actions"><Button variant="secondary" onClick={() => setView(null)}>Close</Button></div>
    </Modal>}
    {editing && <WorkDiaryForm key={editing === "new" ? `new:${projectId}` : editing.id}
      projectId={projectId} entries={entries} record={editing === "new" ? undefined : editing}
      onOpenExisting={existing => { setEditing(null); setView(existing); }} onClose={() => setEditing(null)} />}
  </div>;
}

function WorkDiaryForm({ projectId, entries, record, onClose, onOpenExisting }: {
  projectId: string; entries: VersionedTrackingEntry[]; record?: VersionedTrackingEntry;
  onClose: () => void; onOpenExisting: (entry: VersionedTrackingEntry) => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const definition = record?.definition ?? defaultMetricConfiguration(db, projectId, "daily-work-notes");
  const entryWindow = useEntryWindow(record);
  const [date, setDate] = useState(record?.date ?? businessDay());
  const [lines, setLines] = useState<string[]>(record ? workLines(record) : [""]);
  const [remarks, setRemarks] = useState(record?.values.remarks ?? "");
  const [extra, setExtra] = useState<TrackingValues>(record?.values ?? {});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const existing = entries.find(row => row.date === date && row.id !== record?.id);
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (saving) return; setError("");
    try {
      entryWindow.check(date);
      if (existing) throw new Error("A daily note already exists for this date. Open it from the records list.");
      if (!lines.length || lines.some(line => !line.trim())) throw new Error("Add at least one non-empty work line.");
      const values = { date, works: lines.map(line => line.trim()).join("\n"), remarks,
        ...Object.fromEntries(defaultExtraParameters(definition).map(field => [field.id, extra[field.id] ?? ""])) };
      validateVersionedValues(definition, values);
      setSaving(true);
      const stamp = new Date().toISOString();
      await saveOperationalRecord("defaultTrackingEntries", {
        id: record?.id ?? newId(), projectId, metricId: "daily-work-notes",
        definition, values, date, createdAt: record?.createdAt ?? stamp, updatedAt: stamp,
      });
      toast.success("Daily note saved."); onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the record."); }
    finally { setSaving(false); }
  }
  return <Modal open title={`${record ? "Edit" : "Add"} Work Diary`} onClose={onClose} className="work-entry-modal"
    description="Record the works completed on this date.">
    <form className="record-form work-entry-form" onSubmit={save}>
      <EntryWindowNotice record={record} date={date} />
      <Field label="Date" required><input type="date" value={date} required {...entryWindow.dateProps} onChange={event => setDate(event.target.value)} /></Field>
      <div className="work-entry-lines"><strong>Works executed</strong>
        {lines.map((line, index) => <div className="work-entry-line" key={index}>
          <Field label={`Work ${index + 1}`} required><textarea value={line} required maxLength={2000}
            onChange={event => setLines(current => current.map((value, i) => i === index ? event.target.value : value))} /></Field>
          {lines.length > 1 && <Button type="button" variant="secondary" aria-label={`Remove work ${index + 1}`}
            onClick={() => setLines(current => current.filter((_, i) => i !== index))}><Trash2 size={16} /></Button>}
        </div>)}
        <Button type="button" variant="secondary" onClick={() => setLines(current => [...current, ""])}><Plus size={16} />Add work line</Button>
        <Field label="General remarks"><textarea value={remarks} maxLength={2000} onChange={event => setRemarks(event.target.value)} /></Field>
        {!!defaultExtraParameters(definition).length && <DefaultTrackingFields config={definition} values={extra} onChange={setExtra} isNew={!record} />}
      </div>
      {existing && <div className="info-note" role="alert"><p>A daily note already exists for {displayDate(date)}.</p>
        <Button type="button" variant="secondary" onClick={() => onOpenExisting(existing)}>View existing entry</Button></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={saving || !!existing || entryWindow.locked || entryWindow.isDateLocked(date)}>{saving ? "Saving…" : "Save record"}</Button></div>
    </form>
  </Modal>;
}
