"use client";

import { DateInput } from "./date-input";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useRegisterNavigation } from "./register-navigation";
import { Camera, ImagePlus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { businessDay } from "@/lib/entry-edit-window";
import { displayDate, inRange } from "@/lib/format";
import { newId } from "@/lib/id";
import { preparePhoto } from "@/lib/images";
import { canWrite } from "@/lib/permissions";
import { defaultExtraParameters, defaultMetricConfiguration, type TrackingValues } from "@/lib/default-tracking";
import { validateVersionedValues, type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import { useStore } from "./store";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { Button, Field, Modal, SearchInput, Table, UnsavedChangesPrompt } from "./ui";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { RecordViewActions } from "./record-view-actions";
import { CreateIssueFromNote } from "./site-issues";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { useWorkLogTypes, type WorkLogType } from "./work-log-types";
import { useReportEntryLink } from "./report-entry-link";
import { WorkSheetPage } from "./work-sheet";
import { DiaryPhotoGallery } from "./diary-photo-gallery";
import { CloudMediaImage } from "./cloud-media";
import { sameDraft } from "@/lib/unsaved-changes";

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
  const params = useSearchParams();
  const { trackingViewMetricIds, trackingMetricIds } = useStore();
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const [historyOpen, setHistoryOpen] = useState(() => params.get("tab") === "earlier");
  const showHistory = historyOpen && (viewIds === null || viewIds.includes("work-log"));
  return showHistory ? <><button type="button" className="work-sheet-history-action" onClick={() => setHistoryOpen(false)}>← Work Sheet</button>
    <LegacyWorkLogPage projectId={projectId} /></> :
    <Suspense fallback={<p role="status">Loading Work Sheet…</p>}><WorkSheetPage projectId={projectId} onOpenHistory={() => setHistoryOpen(true)} /></Suspense>;
}

function LegacyWorkLogPage({ projectId }: { projectId: string }) {
  const { db, role, readOnly, trackingMetricIds } = useStore();
  const config = defaultMetricConfiguration(db, projectId, "work-log");
  const { types, loading, error } = useWorkLogTypes(projectId);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<WorkSheet | null>(null);
  const [editing, setEditing] = useState<WorkSheet | "new" | null>(null);
  const canEdit = !readOnly && canWrite(role, "workLogs") &&
    (trackingMetricIds === null || trackingMetricIds.includes("work-log"));
  const entries = useMemo(() => db.defaultTrackingEntries.filter(row =>
    row.projectId === projectId && row.metricId === "work-log"), [db.defaultTrackingEntries, projectId]);
  const sheets = sheetsFor(entries);
  const activityLink = useSearchParams().get("registerActivity") === "1";
  const { from, to } = useReportingPeriod();
  const visible = sheets.filter(sheet => (!activityLink || inRange(sheet.date, from, to)) &&
    (!query || sheet.lines.some(line => [line.values.description, line.values.unit, line.values.remarks]
      .some(value => (value ?? "").toLocaleLowerCase().includes(query.toLocaleLowerCase())))));
  return <div className="work-records-page work-log-page">
    <RegisterHeader title="Earlier dated sheets" description="Saved BOQ sheets retain their original descriptions, quantities, units and remarks." dateControl={activityLink ? undefined : null} />
    <RegisterToolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search earlier sheets" />} />
    {error && <p className="form-error" role="alert">{error}</p>}
    <Table register key={query} className="work-records-table" rows={visible} empty={loading ? "Loading earlier sheets…" : "No earlier dated sheets."}
      rowView={{ label: sheet => `View ${config.name} for ${displayDate(sheet.date)}`, open: setView }}
      columns={[
        { title: "Date", render: sheet => displayDate(sheet.date) },
        { title: "Work items", render: sheet => <span className="work-preview">{sheet.lines.map(line => line.values.description).join(" · ")}</span> },
      ]} />
    {view && <Modal open title={`${config.name} · ${displayDate(view.date)}`} description="Saved work sheet." className="work-entry-modal" onClose={() => setView(null)}>
      <WorkBoqSheet lines={view.lines} />
      <RecordViewActions record={view.lines[0]} onClose={() => setView(null)}
        onEdit={canEdit ? () => { setEditing(view); setView(null); } : undefined} />
    </Modal>}
    {editing && <WorkLogForm key={editing === "new" ? `new:${projectId}` : `edit:${editing.date}`}
      projectId={projectId} entries={entries} types={types} sheet={editing === "new" ? undefined : editing}
      onClose={() => setEditing(null)} onViewExisting={sheet => { setEditing(null); setView(sheet); }}
      onEditExisting={sheet => setEditing(sheet)} />}
  </div>;
}

function WorkBoqSheet({ lines }: { lines: VersionedTrackingEntry[] }) {
  return <><div className="work-boq-scroll"><table className="workspace-table work-boq-table">
    <thead><tr><th scope="col">S.No.</th><th scope="col">Description of work</th><th scope="col" className="numeric-column">Quantity</th><th scope="col">Remarks</th></tr></thead>
    <tbody>{lines.map((line, index) => <tr key={line.id}><td data-table-column="serial">{index + 1}</td>
      <td>{line.values.description || "—"}</td>
      <td className="numeric-column">{line.values.quantity !== undefined && line.values.quantity !== "" ? `${line.values.quantity} ${line.values.unit ?? ""}` : "—"}</td>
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
      <Field label="Date" required><DateInput value={date} required {...entryWindow.dateProps} readOnly={!!sheet || entryWindow.dateProps.readOnly}
        onChange={next => { setDate(next); setDrafts(draftsFor(next, entries, types)); setError(""); }} /></Field>
      {existing && <div className="info-note" role="alert"><p>A work sheet already exists for {displayDate(date)}.</p>
        <Button type="button" variant="secondary" onClick={() => onViewExisting(existing)}>View existing sheet</Button>
        {!entryWindow.locked && !entryWindow.isDateLocked(date) && <Button type="button" variant="secondary" onClick={() => onEditExisting(existing)}>Edit existing sheet</Button>}
      </div>}
      <div className="work-boq-scroll"><table className="workspace-table work-boq-table">
        <thead><tr><th scope="col">S.No.</th><th scope="col">Description of work</th><th scope="col">Quantity</th><th scope="col">Remarks</th></tr></thead>
        <tbody>{drafts.map((row, index) => <tr key={row.key}><td data-table-column="serial">{index + 1}</td>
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

function useWorkDiaryEntries(projectId: string) {
  const { db } = useStore();
  return useMemo(() => db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === "daily-work-notes"),
    [db.defaultTrackingEntries, projectId]);
}

function WorkDiaryPage({ projectId }: { projectId: string }) {
  const { db, role, readOnly, trackingMetricIds, deleteOperationalRecord } = useStore();
  const request = useReportEntryLink(projectId);
  const config = defaultMetricConfiguration(db, projectId, "daily-work-notes");
  const { from, to, minimumDate } = useReportingPeriod();
  const { search: query, setSearch: setQuery, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId);
  const [editing, setEditing] = useState<VersionedTrackingEntry | "new" | null>(null);
  const writable = !readOnly && canWrite(role, "workLogs") &&
    (trackingMetricIds === null || trackingMetricIds.includes("daily-work-notes"));
  const entries = useWorkDiaryEntries(projectId);
  const view = entries.find(row => row.id === detailId && (!minimumDate || row.date >= minimumDate));
  const filters = `${from}:${to}:${query}`;
  const periodEntries = entries.filter(row => inRange(row.date, from, to));
  const visible = periodEntries.filter(row => !query ||
    [row.values.works, row.values.remarks].some(value => (value ?? "").toLocaleLowerCase().includes(query.toLocaleLowerCase())))
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const addNote = writable ? <Button onClick={() => setEditing("new")}><Plus size={16} />Add daily note</Button> : undefined;
  return <div className="work-records-page work-diary-page">
    <RegisterHeader title={config.name} description="Keep dated site notes, remarks, and photos." />
    <RegisterToolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search daily notes" />}
      action={addNote} />
    {detailId && !view && <p className="info-note" role="status">
      This diary entry is unavailable. <button className="text-link" type="button" onClick={closeDetail}>Dismiss</button>
    </p>}
    <Table key={filters} className="work-diary-table work-value-table" rows={visible} empty="No daily notes for this period."
      showAdditionalFields={false}
      rowView={{ label: row => `View Work Diary for ${displayDate(row.date)}`, open: entry => openDetail(entry.id) }}
      recordList={{ totalCount: viewableRecordCount(entries, minimumDate), periodCount: periodEntries.length,
        history: { scope, filters }, onClear: () => setQuery(""), onChangePeriod: openReportingPeriodSelector }}
      action={addNote}
      columns={[
        { title: "Sl. No.", className: "work-serial", render: (_row, index) => index + 1 },
        { title: "Date", render: row => displayDate(row.date) },
        { title: "Works executed", render: row => workLines(row).join(" · ") || "—" },
        { title: "Photos", className: "table-secondary", render: row => row.diaryPhotos?.length ? `${row.diaryPhotos.length} photo${row.diaryPhotos.length === 1 ? "" : "s"}` : "—" },
      ]} />
    {view && <Modal open title={`Work Diary · ${displayDate(view.date)}`} description="Saved record details." onClose={closeDetail}>
      <dl className="details"><div><dt>Date</dt><dd>{displayDate(view.date)}</dd></div>
        <div><dt>Works executed</dt><dd><ol className="work-note-lines">{workLines(view).map((line, i) => <li key={i}>{line}</li>)}</ol></dd></div>
        <div><dt>General remarks</dt><dd>{view.values.remarks || "—"}</dd></div>
        {!!view.diaryPhotos?.length && <div><dt>Photos of work done</dt><dd><DiaryPhotoGallery photos={view.diaryPhotos} /></dd></div>}
        {defaultExtraParameters(view.definition).map(field => <div key={field.id}><dt>{field.name}{field.unit ? ` (${field.unit})` : ""}</dt><dd>{view.values[field.id] || "—"}</dd></div>)}
      </dl><RecordViewActions record={view} onClose={closeDetail}
        onEdit={writable ? () => { setEditing(view); closeDetail(); } : undefined}
        deleteTitle={`Delete Work Diary entry on ${displayDate(view.date)}?`}
        onDelete={writable ? () => deleteOperationalRecord("defaultTrackingEntries", view.id) : undefined}>
        <CreateIssueFromNote key={view.id} note={view} />
      </RecordViewActions>
    </Modal>}
    {writable && (editing || request.date) && <WorkDiaryForm key={editing && editing !== "new" ? editing.id : `new:${projectId}`}
      projectId={projectId} entries={entries} record={editing && editing !== "new" ? editing : undefined} initialDate={request.date ?? undefined}
      onOpenExisting={existing => { setEditing(null); request.dismiss(); openDetail(existing.id); }}
      onClose={() => { setEditing(null); request.dismiss(); }} />}
  </div>;
}

export function WorkDiaryRecordingDialog({ projectId, date, onClose, onSaved, onOpenExisting }: {
  projectId: string; date: string; onClose: () => void; onSaved: () => void;
  onOpenExisting: (entry: VersionedTrackingEntry) => void;
}) {
  const entries = useWorkDiaryEntries(projectId);
  return <WorkDiaryForm projectId={projectId} initialDate={date} entries={entries}
    onClose={onClose} onSaved={onSaved} onOpenExisting={onOpenExisting} />;
}

function WorkDiaryForm({ projectId, entries, record, initialDate, onClose, onSaved, onOpenExisting }: {
  projectId: string; entries: VersionedTrackingEntry[]; record?: VersionedTrackingEntry; initialDate?: string;
  onClose: () => void; onSaved?: () => void; onOpenExisting: (entry: VersionedTrackingEntry) => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const definition = record?.definition ?? defaultMetricConfiguration(db, projectId, "daily-work-notes");
  const entryWindow = useEntryWindow(record);
  const [date, setDate] = useState(record?.date ?? initialDate ?? businessDay());
  const [lines, setLines] = useState<string[]>(record ? workLines(record) : [""]);
  const [remarks, setRemarks] = useState(record?.values.remarks ?? "");
  const [photos, setPhotos] = useState(record?.diaryPhotos ?? []);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [extra, setExtra] = useState<TrackingValues>(record?.values ?? {});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pendingExisting, setPendingExisting] = useState<VersionedTrackingEntry | null>(null);
  const extraValues = (values: TrackingValues) => Object.fromEntries(
    defaultExtraParameters(definition).map(field => [field.id, values[field.id] ?? ""]),
  );
  const [opened] = useState(() => ({
    date,
    lines: record ? workLines(record) : [""],
    remarks: record?.values.remarks ?? "",
    photos: (record?.diaryPhotos ?? []).map(photo => ({ id: photo.id, path: photo.path, caption: photo.caption })),
    extra: extraValues(record?.values ?? {}),
  }));
  const changed = !sameDraft(opened, {
    date, lines, remarks,
    photos: photos.map(photo => ({ id: photo.id, path: photo.path, caption: photo.caption })),
    extra: extraValues(extra),
  });
  function beforeClose() {
    if (saving || photoBusy) return false;
    if (changed) {
      setConfirmDiscard(true);
      return false;
    }
    return true;
  }
  function requestClose() { if (beforeClose()) onClose(); }
  const existing = entries.find(row => row.date === date && row.id !== record?.id);
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (saving || photoBusy) return; setError("");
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
        definition, values, date, diaryPhotos: photos,
        createdAt: record?.createdAt ?? stamp, updatedAt: stamp,
      });
      toast.success("Daily note saved."); (onSaved ?? onClose)();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the record."); }
    finally { setSaving(false); }
  }
  async function addPhotos(files: FileList | null) {
    if (!files?.length || photoBusy) return;
    setPhotoError(""); setPhotoBusy(true);
    try {
      const selected = Array.from(files);
      if (photos.length + selected.length > 8) throw new Error("Choose up to eight photos per daily note.");
      const prepared: NonNullable<VersionedTrackingEntry["diaryPhotos"]> = [];
      for (let index = 0; index < selected.length; index++) {
        try {
          prepared.push({ id: newId(), path: await preparePhoto(selected[index]), caption: "" });
        } catch (cause) {
          throw new Error(`Photo ${index + 1} could not be prepared: ${cause instanceof Error ? cause.message : "Try a different image."}`);
        }
      }
      setPhotos(current => [...current, ...prepared]);
    } catch (cause) { setPhotoError(cause instanceof Error ? cause.message : "Could not add photos."); }
    finally { setPhotoBusy(false); }
  }
  return <><Modal open title={`${record ? "Edit" : "Add"} Work Diary`} onBeforeClose={beforeClose} onClose={onClose} className="work-entry-modal"
    description="Record the works completed on this date.">
    <form className="record-form work-entry-form" onSubmit={save}>
      <EntryWindowNotice record={record} date={date} />
      <Field label="Date" required><DateInput value={date} required {...entryWindow.dateProps} onChange={setDate} /></Field>
      <div className="work-entry-lines"><strong>Works executed</strong>
        {lines.map((line, index) => <div className="work-entry-line" key={index}>
          <Field label={`Work ${index + 1}`} required><textarea value={line} required maxLength={2000}
            onChange={event => setLines(current => current.map((value, i) => i === index ? event.target.value : value))} /></Field>
          {lines.length > 1 && <Button type="button" variant="secondary" aria-label={`Remove work ${index + 1}`}
            onClick={() => setLines(current => current.filter((_, i) => i !== index))}><Trash2 size={16} /></Button>}
        </div>)}
        <Button type="button" variant="secondary" onClick={() => setLines(current => [...current, ""])}><Plus size={16} />Add work line</Button>
        <Field label="General remarks"><textarea value={remarks} maxLength={2000} onChange={event => setRemarks(event.target.value)} /></Field>
        <div className="diary-photo-section"><strong>Photos of work done <span className="muted">(optional)</span></strong>
          <div className="diary-photo-choices">
            <label className="btn btn-secondary"><ImagePlus size={16} />Choose photos
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={photoBusy || saving}
                onChange={event => { void addPhotos(event.target.files); event.target.value = ""; }} />
            </label>
            <label className="btn btn-secondary"><Camera size={16} />Take photo
              <input type="file" accept="image/*" capture="environment" disabled={photoBusy || saving}
                onChange={event => { void addPhotos(event.target.files); event.target.value = ""; }} />
            </label>
          </div>
          {photoBusy && <small role="status">Preparing photos…</small>}
          {photoError && <small className="field-error" role="alert">{photoError}</small>}
          {!!photos.length && <div className="diary-photo-grid">{photos.map((photo, index) => <div className="diary-photo-draft" key={photo.id}>
            <CloudMediaImage path={photo.path} alt={`Work photo ${index + 1} preview`} />
            <Field label={`Caption for photo ${index + 1}`}><input value={photo.caption} maxLength={160}
              onChange={event => setPhotos(current => current.map(item => item.id === photo.id ? { ...item, caption: event.target.value } : item))} /></Field>
            <Button type="button" variant="secondary" disabled={saving} onClick={() => setPhotos(current => current.filter(item => item.id !== photo.id))}
              aria-label={`Remove photo ${index + 1}`}><Trash2 size={16} />Remove</Button>
          </div>)}</div>}
        </div>
        {!!defaultExtraParameters(definition).length && <DefaultTrackingFields config={definition} values={extra} onChange={setExtra} isNew={!record} />}
      </div>
      {existing && <div className="info-note" role="alert"><p>A daily note already exists for {displayDate(date)}.</p>
        <Button type="button" variant="secondary" onClick={() => {
          if (changed) { setPendingExisting(existing); setConfirmDiscard(true); }
          else onOpenExisting(existing);
        }}>View existing entry</Button></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" disabled={saving || photoBusy} onClick={requestClose}>Cancel</Button>
        <Button type="submit" disabled={saving || photoBusy || !!existing || entryWindow.locked || entryWindow.isDateLocked(date)}>{saving ? "Saving…" : "Save record"}</Button></div>
    </form>
  </Modal>
  <UnsavedChangesPrompt open={confirmDiscard} onStay={() => { setConfirmDiscard(false); setPendingExisting(null); }}
    onDiscard={() => {
      setConfirmDiscard(false);
      if (pendingExisting) onOpenExisting(pendingExisting);
      else onClose();
    }} />
  </>;
}
