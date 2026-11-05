"use client";

import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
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

type Kind = "work-log" | "daily-work-notes";
type WorkRow = { key: string; values: TrackingValues };
const blankRow = (): WorkRow => ({ key: newId(), values: { description: "", unit: "", quantity: "", remarks: "" } });
const workLines = (entry: VersionedTrackingEntry) => (entry.values.works ?? "").split("\n").filter(Boolean);

export function WorkRecordsPage({ projectId, kind }: { projectId: string; kind: Kind }) {
  const { db, role, readOnly } = useStore();
  const config = defaultMetricConfiguration(db, projectId, kind);
  const { from, to } = useReportingPeriod();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<VersionedTrackingEntry | "new" | null>(null);
  const [view, setView] = useState<VersionedTrackingEntry | null>(null);
  const writable = !readOnly && canWrite(role, "workLogs");
  const entries = useMemo(() => db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === kind), [db.defaultTrackingEntries, projectId, kind]);
  const visible = entries.filter(row => inRange(row.date, from, to) &&
    (kind === "work-log" ? [row.values.description, row.values.unit, row.values.remarks] : [row.values.works, row.values.remarks])
      .some(value => (value ?? "").toLocaleLowerCase().includes(query.toLocaleLowerCase())))
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const diary = kind === "daily-work-notes";
  const name = diary ? "Daily Work Notes" : "Work Log";
  const actions = (row: VersionedTrackingEntry) => <CompactRecordActions
    name={`${name} for ${displayDate(row.date)}`} record={row}
    onView={() => setView(row)} onEdit={writable ? () => setEditing(row) : undefined} />;
  return <div className="work-records-page">
    <PageHeading title={config.name} description={config.description}
      action={writable ? <Button onClick={() => setEditing("new")}><Plus size={16} />{diary ? "Add daily note" : "Add work entry"}</Button> : undefined} />
    <div className="work-record-filters"><SearchInput value={query} onChange={setQuery} placeholder={diary ? "Search daily notes" : "Search work entries"} /><CompactRecordPeriod /></div>
    <Table className="work-records-table" rows={visible} empty={`No ${diary ? "daily notes" : "work entries"} for this period.`}
      columns={diary ? [
        { title: "Date", render: row => displayDate(row.date) },
        { title: "Works executed", render: row => <span className="work-preview">{workLines(row).slice(0, 2).join(" · ") || "—"}</span> },
        { title: "Actions", render: actions },
      ] : [
        { title: "Date", render: row => displayDate(row.date) },
        { title: "Description of work", render: row => row.values.description || "—" },
        { title: "Unit", render: row => row.values.unit || "—" },
        { title: "Quantity executed", render: row => row.values.quantity || "—" },
        { title: "Remarks", render: row => row.values.remarks || "—" },
        { title: "Actions", render: actions },
      ]}
      mobileCard={row => <div className="work-record-card">
        <div><strong>{displayDate(row.date)}</strong>{!diary && <strong>{row.values.quantity} {row.values.unit}</strong>}</div>
        <p>{diary ? workLines(row).slice(0, 2).join(" · ") : row.values.description}</p>
        {!diary && row.values.remarks && <small>{row.values.remarks}</small>}
        {actions(row)}
      </div>} />
    {view && <Modal open title={`${name} · ${displayDate(view.date)}`} description="Saved record details." onClose={() => setView(null)}>
      <dl className="details"><div><dt>Date</dt><dd>{displayDate(view.date)}</dd></div>
        {diary ? <>
          <div><dt>Works executed</dt><dd><ol className="work-note-lines">{workLines(view).map((line, i) => <li key={i}>{line}</li>)}</ol></dd></div>
          <div><dt>General remarks</dt><dd>{view.values.remarks || "—"}</dd></div>
        </> : <>{(["description", "unit", "quantity", "remarks"] as const).map(id => <div key={id}>
          <dt>{view.definition.parameters.find(p => p.id === id)?.name ?? id}</dt><dd>{view.values[id] || "—"}</dd>
        </div>)}</>}
        {defaultExtraParameters(view.definition).map(field => <div key={field.id}><dt>{field.name}{field.unit ? ` (${field.unit})` : ""}</dt><dd>{view.values[field.id] || "—"}</dd></div>)}
      </dl><div className="form-actions"><Button variant="secondary" onClick={() => setView(null)}>Close</Button></div>
    </Modal>}
    {editing && <WorkRecordForm key={editing === "new" ? `new:${projectId}:${kind}` : editing.id}
      projectId={projectId} kind={kind} entries={entries} record={editing === "new" ? undefined : editing}
      onOpenExisting={existing => { setEditing(null); setView(existing); }}
      onClose={() => setEditing(null)} />}
  </div>;
}

function WorkRecordForm({ projectId, kind, entries, record, onClose, onOpenExisting }: {
  projectId: string; kind: Kind; entries: VersionedTrackingEntry[]; record?: VersionedTrackingEntry; onClose: () => void;
  onOpenExisting: (entry: VersionedTrackingEntry) => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const diary = kind === "daily-work-notes";
  const definition = record?.definition ?? defaultMetricConfiguration(db, projectId, kind);
  const entryWindow = useEntryWindow(record);
  const [date, setDate] = useState(record?.date ?? businessDay());
  const [rows, setRows] = useState<WorkRow[]>(record ? [{ key: record.id, values: record.values }] : [blankRow()]);
  const [lines, setLines] = useState<string[]>(record ? workLines(record) : [""]);
  const [remarks, setRemarks] = useState(record?.values.remarks ?? "");
  const [extra, setExtra] = useState<TrackingValues>(record?.values ?? {});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const existing = diary ? entries.find(row => row.date === date && row.id !== record?.id) : undefined;
  const name = diary ? "Daily Work Notes" : "Work Log";

  function updateRow(index: number, id: string, value: string) {
    setRows(current => current.map((row, i) => i === index ? { ...row, values: { ...row.values, [id]: value } } : row));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    let completed = 0;
    try {
      entryWindow.check(date);
      if (existing) throw new Error("A daily note already exists for this date. Open it from the records list.");
      if (diary && (!lines.length || lines.some(line => !line.trim()))) throw new Error("Add at least one non-empty work line.");
      const values = diary ? [{ date, works: lines.map(line => line.trim()).join("\n"), remarks, ...Object.fromEntries(defaultExtraParameters(definition).map(field => [field.id, extra[field.id] ?? ""])) }]
        : rows.map(row => ({ ...row.values, date }));
      for (const value of values) validateVersionedValues(definition, value);
      setSaving(true);
      for (const value of values) {
        const stamp = new Date().toISOString();
        await saveOperationalRecord("defaultTrackingEntries", {
          id: record?.id ?? rows[completed]?.key ?? newId(), projectId, metricId: kind,
          definition, values: value, date,
          createdAt: record?.createdAt ?? stamp, updatedAt: stamp,
        });
        completed++;
      }
      toast.success(diary ? "Daily note saved." : `${completed} work ${completed === 1 ? "item" : "items"} saved.`);
      onClose();
    } catch (cause) {
      if (completed && !diary) setRows(current => current.slice(completed));
      setError(`${completed ? `${completed} work item${completed === 1 ? " was" : "s were"} saved. Remaining items were kept in this form. ` : ""}${cause instanceof Error ? cause.message : "Could not save the record."}`);
    } finally { setSaving(false); }
  }

  return <Modal open title={`${record ? "Edit" : "Add"} ${name}`} onClose={onClose} className="work-entry-modal"
    description={diary ? "Record the works completed on this date." : "Add one or more measured work items for this date."}>
    <form className="record-form work-entry-form" onSubmit={save}>
      <EntryWindowNotice record={record} date={date} />
      <Field label="Date" required><input type="date" value={date} required {...entryWindow.dateProps} onChange={event => setDate(event.target.value)} /></Field>
      {diary ? <div className="work-entry-lines">
        <strong>Works executed</strong>
        {lines.map((line, index) => <div className="work-entry-line" key={index}>
          <Field label={`Work ${index + 1}`} required><textarea value={line} required maxLength={2000} onChange={event => setLines(current => current.map((value, i) => i === index ? event.target.value : value))} /></Field>
          {lines.length > 1 && <Button type="button" variant="secondary" aria-label={`Remove work ${index + 1}`} onClick={() => setLines(current => current.filter((_, i) => i !== index))}><Trash2 size={16} /></Button>}
        </div>)}
        <Button type="button" variant="secondary" onClick={() => setLines(current => [...current, ""])}><Plus size={16} />Add work line</Button>
        <Field label="General remarks"><textarea value={remarks} maxLength={2000} onChange={event => setRemarks(event.target.value)} /></Field>
        {!!defaultExtraParameters(definition).length && <DefaultTrackingFields config={definition} values={extra} onChange={setExtra} isNew={!record} />}
      </div> : <div className="work-entry-rows">
        {rows.map((row, index) => <fieldset key={row.key} className="work-entry-row">
          <legend>Work item {index + 1}</legend>
          <div className="work-entry-grid">
            <Field label="Description of work" required><input value={row.values.description ?? ""} required maxLength={2000} onChange={event => updateRow(index, "description", event.target.value)} /></Field>
            <Field label="Unit" required><input value={row.values.unit ?? ""} required maxLength={2000} onChange={event => updateRow(index, "unit", event.target.value)} /></Field>
            <Field label="Quantity executed" required><input type="number" step="any" value={row.values.quantity ?? ""} required onChange={event => updateRow(index, "quantity", event.target.value)} /></Field>
            <Field label="Remarks"><input value={row.values.remarks ?? ""} maxLength={2000} onChange={event => updateRow(index, "remarks", event.target.value)} /></Field>
          </div>
          {!!defaultExtraParameters(definition).length && <DefaultTrackingFields config={definition} values={row.values} onChange={values => setRows(current => current.map((item, i) => i === index ? { ...item, values } : item))} isNew={!record} />}
          {!record && rows.length > 1 && <Button type="button" variant="secondary" onClick={() => setRows(current => current.filter((_, i) => i !== index))}>Remove item</Button>}
        </fieldset>)}
        {!record && <Button type="button" variant="secondary" onClick={() => setRows(current => [...current, blankRow()])}><Plus size={16} />Add another work item</Button>}
      </div>}
      {existing && <div className="info-note" role="alert"><p>A daily note already exists for {displayDate(date)}.</p><Button type="button" variant="secondary" onClick={() => onOpenExisting(existing)}>View existing entry</Button></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={saving || !!existing || entryWindow.locked || entryWindow.isDateLocked(date)}>{saving ? "Saving…" : "Save record"}</Button></div>
    </form>
  </Modal>;
}
