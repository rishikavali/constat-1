"use client";
import { DateInput } from "./date-input";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { businessDay, entryTimeError, entryWindowLocked } from "@/lib/entry-edit-window";
import { projectVersionedEntries, recordDefinition, validateVersionedValues } from "@/lib/versioned-tracking";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, Save, Trash2, Plus, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { defaultExtraParameters, defaultMetricConfiguration, validateDefaultValues, type TrackingValues } from "@/lib/default-tracking";
import { useLegacyHistory } from "./tracking-display";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { defaultTrackingValue } from "./tracking-display";
import { employeeTypeOf, type TechnicalAttendance } from "@/lib/models";
import { useAttendanceRoster, type AttendancePerson } from "./attendance-roster";
import { displayDate } from "@/lib/format";
import { canWrite } from "@/lib/permissions";
import { attendanceDays, type AttendanceDay } from "@/lib/attendance-days";
import { savedAttendanceMarks } from "@/lib/attendance-overview";
import { newId } from "@/lib/id";
import { AttendanceDayRequestError, readAttendanceDay, type AttendanceMarkInput } from "@/lib/supabase/attendance-day";
import { useStore } from "./store";
import { attendanceChanged } from "@/lib/unsaved-changes";
import { Badge, Button, Confirm, Empty, Field, Modal, ModalDismiss, PageHeading, SearchInput, Stat, Table, UnsavedChangesPrompt } from "./ui";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { RecordViewActions } from "./record-view-actions";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useReportEntryLink } from "./report-entry-link";
import { replaceRegisterQuery, useAttendanceDashboardReturn, useRegisterNavigation } from "./register-navigation";
import { reportLinkedDate } from "@/lib/daily-report-navigation";
type AttendanceTablePerson = Pick<AttendancePerson, "id" | "name" | "designation" | "employeeType"> & { unavailable?: boolean };

function attendancePersonOrder(a: AttendancePerson, b: AttendancePerson) {
  return Number(employeeTypeOf(a) === "Non-Technical") - Number(employeeTypeOf(b) === "Non-Technical") ||
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

export function useAttendancePeople(projectId: string, includeVersioned = false) {
  const { db, role, trackingViewMetricIds } = useStore();
  const needsRoster = role === "Employee" &&
    !(trackingViewMetricIds?.includes("employees") && trackingViewMetricIds?.includes("non-technical-employees"));
  const roster = useAttendanceRoster(projectId, needsRoster);
  const people = needsRoster ? roster.people :
    (includeVersioned ? projectVersionedEntries(db).employees : db.employees).filter(employee => employee.projectId === projectId);
  return { roster, people };
}

function AttendanceEmployeeTable({ people, attendance, notes, onView }: {
  people: AttendanceTablePerson[];
  attendance: (person: AttendanceTablePerson) => React.ReactNode;
  notes: (person: AttendanceTablePerson) => React.ReactNode;
  onView?: (person: AttendanceTablePerson) => void;
}) {
  return <div className="table-scroll attendance-employee-table-scroll" role="region" aria-label="Employee attendance" tabIndex={0}>
    <table className="workspace-table attendance-employee-table">
      <thead><tr>{["Sl. No.", "Employee", "Designation", "Category", "Attendance", "Notes"].map(label =>
        <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{people.map((person, index) => <tr key={person.id}>
        <td data-table-column="serial">{index + 1}</td>
        <th scope="row">{onView ? <button type="button" className="text-link"
          aria-label={`View attendance for ${person.name}`} onClick={() => onView(person)}>{person.name}</button> : person.name}</th>
        <td>{person.designation || "—"}</td>
        <td className="table-secondary">{person.unavailable ? "Unavailable" :
          employeeTypeOf(person) === "Technical" ? "Technical" : "Non-technical"}</td>
        <td>{attendance(person)}</td>
        <td>{notes(person)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function AttendancePage({ projectId }: { projectId: string }) {
  const searchParams = useSearchParams();
  const employeeId = searchParams.get("employeeId") ?? "";
  const request = useReportEntryLink(projectId);
  const { search, setSearch, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId, "viewDate", ["attendanceStatus", "reportReturn"]);
  const linkedDay = !employeeId && detailId && detailId === reportLinkedDate(searchParams, projectId) ? detailId : null;
  const backToDashboard = useAttendanceDashboardReturn(projectId, searchParams.get("reportReturn") === "dashboard" ? linkedDay : null);
  const closeDay = backToDashboard ?? closeDetail;
  const requestedStatus = searchParams.get("attendanceStatus");
  const attendanceStatus = linkedDay &&
    (requestedStatus === "Present" || requestedStatus === "Absent") ? requestedStatus : null;
  const [inspecting, setInspecting] = useState<{ person: AttendanceTablePerson; date: string } | null>(null);
  const [markDate, setDate] = useState(request.date ?? businessDay());
  const [markOpen, setMarkOpen] = useState(false);
  const { db, readOnly, role, trackingViewMetricIds, trackingMetricIds } = useStore();
  const { roster, people } = useAttendancePeople(projectId, Boolean(employeeId || detailId));
  const rosterLoading = roster.loading;
  const rosterError = roster.error;
  const { from, to, outsideBoundary, minimumDate } = useReportingPeriod();
  const attendanceRecords = employeeId || detailId
    ? savedAttendanceMarks(db, projectId, "", "").entries
    : db.attendance;
  const filteredPerson = employeeId ? people.find(person => person.id === employeeId) : undefined;
  const validEmployee = !employeeId || !!filteredPerson || attendanceRecords.some(row => row.employeeId === employeeId && row.projectId === projectId);
  const employeeName = filteredPerson?.name ?? (validEmployee ? "Saved employee" : "Unavailable employee");
  const allDays = attendanceDays(attendanceRecords, projectId, "", "");
  const periodDays = attendanceDays(attendanceRecords, projectId, from, to, outsideBoundary);
  const savedStatus = (day: AttendanceDay) => day.entries.find(entry => entry.employeeId === employeeId)?.status ?? "Not recorded";
  const query = search.trim().toLowerCase();
  const days = !validEmployee ? [] : query ? periodDays.filter(day => [day.date, displayDate(day.date), employeeId ? savedStatus(day) : ""]
    .some(text => text.toLowerCase().includes(query))) : periodDays;
  const fullRoster = !rosterLoading && !rosterError && (role !== "Employee" ||
    Boolean(trackingViewMetricIds?.includes("employees") && trackingViewMetricIds?.includes("non-technical-employees")));
  const canEdit = !readOnly && canWrite(role, "attendance") &&
    (trackingMetricIds == null || trackingMetricIds.includes("attendance"));
  const selectedDay = detailId && validEmployee && (!minimumDate || detailId >= minimumDate)
    ? allDays.find(day => day.date === detailId) : undefined;
  const individualDate = employeeId ? selectedDay?.date : undefined;
  const mode = canEdit && (markOpen || request.date) ? "mark" : !employeeId && selectedDay ? "view" : "list";
  const date = mode === "view" && selectedDay ? selectedDay.date : markDate;
  const selected = (allDays.find(day => day.date === date)?.entries ?? []).filter(row =>
    !employeeId || row.employeeId === employeeId);
  useLayoutEffect(() => { if (mode === "view") window.scrollTo(0, 0); }, [mode]);
  const closeMark = () => { setMarkOpen(false); request.dismiss(); };
  const individualMark = individualDate
    ? attendanceRecords.find(row => row.projectId === projectId && row.employeeId === employeeId && row.date === individualDate)
    : undefined;
  const openMark = (nextDate: string) => {
    setDate(nextDate);
    setMarkOpen(true);
    if (detailId) closeDetail();
  };
  const clearEmployee = () => replaceRegisterQuery(params => params.delete("employeeId"));
  const unfiltered = new URLSearchParams(searchParams.toString());
  unfiltered.delete("employeeId");
  unfiltered.delete("viewDate");
  const filters = `${employeeId}:${from}:${to}:${search}`;
  return (
    <div className="attendance-page">
      {mode === "list" ? <>
        <RegisterHeader title="Daily Attendance" description="Review and mark attendance for your site team." />
        <RegisterToolbar search={<SearchInput value={search} onChange={setSearch} placeholder="Search attendance…" />}
          action={canEdit && <Button onClick={() => openMark(businessDay())}><Plus size={16} />Mark attendance</Button>} />
      </> : <PageHeading
        title="Daily Attendance"
        description="Review and mark attendance for your site team."
        action={mode === "view" ? <div className="attendance-page-actions">
          <Button variant="secondary" onClick={closeDay}><ArrowLeft size={16} />{backToDashboard ? "Back to Dashboard" : "Back to records"}</Button>
        </div> : undefined}
      />}
      {employeeId && <div className="attendance-employee-filter">
        <span role="status">Employee: <strong>{employeeName}</strong></span>
        <Link href={unfiltered.size ? `/attendance?${unfiltered}` : "/attendance"} scroll={false} replace
          onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            event.preventDefault();
            replaceRegisterQuery(params => { params.delete("employeeId"); params.delete("viewDate"); });
          }}>Clear filter</Link>
      </div>}
      {detailId && !selectedDay && !rosterLoading && <p className="info-note" role="status">
        This attendance record is unavailable. <button className="text-link" type="button" onClick={closeDay}>Dismiss</button>
      </p>}
      <div hidden={mode !== "list"}>
        <Table
          key={filters}
          className="attendance-days-table workforce-register-table work-value-table"
          rows={days}
          rowView={{ label: day => employeeId ? `View attendance for ${employeeName} on ${displayDate(day.date)}` : "View record",
            open: day => openDetail(day.date) }}
          showAdditionalFields={false}
          recordList={{ totalCount: viewableRecordCount(allDays, minimumDate), periodCount: periodDays.length,
            history: { scope, filters }, onClear: () => { setSearch(""); clearEmployee(); },
            onChangePeriod: openReportingPeriodSelector }}
          action={canEdit ? <Button onClick={() => openMark(businessDay())}>Mark attendance</Button> : undefined}
          empty="No attendance recorded for this period."
          emptyDescription="Choose another period or mark attendance for a day."
          columns={[
            { title: "Sl. No.", className: "work-serial", render: (_day, index) => index + 1 },
            { title: "Date", render: (day) => displayDate(day.date) },
            ...(employeeId ? [{
              title: "Attendance", render: (day: AttendanceDay) =>
                <Badge>{savedStatus(day)}</Badge>,
            }] : [
              { title: "Total present", className: "work-numeric", render: (day: AttendanceDay) => day.present },
              { title: "Total absent", className: "work-numeric", render: (day: AttendanceDay) => day.absent },
            ]),
          ]}
        />
      </div>
      {mode === "view" && (rosterLoading ? <p role="status">Loading attendance details…</p> : rosterError ? <p role="alert">Attendance details could not be loaded: {rosterError} <Button variant="secondary" onClick={roster.retry}>Retry</Button></p> : <>
        {attendanceStatus && <div className="attendance-employee-filter">
          <span role="status">Attendance: <strong>{attendanceStatus}</strong></span>
          <button type="button" className="text-link" onClick={() => replaceRegisterQuery(params => params.delete("attendanceStatus"))}>Show full attendance</button>
        </div>}
        <AttendanceDayView projectId={projectId} date={date}
          entries={attendanceStatus ? selected.filter(entry => entry.status === attendanceStatus) : selected} people={people}
          rosterKnown={!attendanceStatus && fullRoster && date === businessDay()} statusFilter={attendanceStatus}
          onView={attendanceStatus ? person => setInspecting({ person, date }) : undefined} />
        <RecordViewActions record={{ date }} onClose={closeDay}
          onEdit={canEdit ? () => openMark(date) : undefined} />
      </>)}
      {mode === "view" && attendanceStatus && inspecting?.date === date && <IndividualAttendanceRecord
        key={inspecting.person.id} date={date} employeeName={inspecting.person.name}
        entry={selected.find(entry => entry.employeeId === inspecting.person.id)} editable={canEdit}
        onClose={() => setInspecting(null)} />}
      {individualDate && employeeId && validEmployee && <IndividualAttendanceRecord
        key={`${projectId}:${employeeId}:${individualDate}`}
        date={individualDate} employeeName={employeeName} entry={individualMark} editable={canEdit}
        onClose={closeDetail} />}
      {mode === "mark" && <AttendanceMarkDialog projectId={projectId} initialDate={date}
        people={people} roster={roster} attendanceRecords={attendanceRecords} onClose={closeMark} />}
    </div>
  );
}

export function AttendanceMarkDialog({ projectId, initialDate, people, roster, attendanceRecords, onClose, onSaved }: {
  projectId: string;
  initialDate: string;
  people: AttendancePerson[];
  roster: ReturnType<typeof useAttendanceRoster>;
  attendanceRecords: TechnicalAttendance[];
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [date, setDate] = useState(initialDate);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingDismiss, setPendingDismiss] = useState<{ kind: "close" } | { kind: "date"; date: string } | null>(null);
  const beforeClose = () => {
    if (busy) return false;
    if (!dirty && date === initialDate) return true;
    setPendingDismiss({ kind: "close" });
    return false;
  };
  const marked = attendanceRecords.some(row => row.projectId === projectId && row.date === date);
  return <>
    <Modal open title={marked ? "Edit attendance" : "Mark attendance"} onBeforeClose={beforeClose} onClose={onClose} className="attendance-mark-modal">
      {roster.loading ? <p role="status">Loading employees…</p> : roster.error
        ? <p role="alert">Employees could not be loaded: {roster.error} <Button variant="secondary" onClick={roster.retry}>Retry</Button></p>
        : <DailyAttendance
          key={`${projectId}:${date}`} projectId={projectId} date={date} people={people}
          onSaved={onSaved ?? onClose} refreshInPlace={!!onSaved}
          onCancel={() => { if (beforeClose()) onClose(); }} onDirtyChange={setDirty} onBusyChange={setBusy}
          dateControl={<div className="attendance-date-field"><DateInput label="Attendance date" required value={date} disabled={busy} onChange={next => {
            if (!next || next === date) return;
            if (dirty) setPendingDismiss({ kind: "date", date: next });
            else setDate(next);
          }} /></div>}
        />}
    </Modal>
    <UnsavedChangesPrompt open={pendingDismiss !== null} onStay={() => setPendingDismiss(null)}
      onDiscard={() => {
        if (pendingDismiss?.kind === "date") setDate(pendingDismiss.date);
        else onClose();
        setPendingDismiss(null);
      }} />
  </>;
}

function IndividualAttendanceRecord({ date, employeeName, entry, editable, onClose }: {
  date: string; employeeName: string; entry?: TechnicalAttendance; editable: boolean; onClose: () => void;
}) {
  const { db, saveOperationalRecord, deleteOperationalRecord } = useStore();
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState(entry?.status ?? "Present");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const window = useEntryWindow(entry, !!entry && editable);
  const title = `${employeeName} · ${displayDate(date)}`;
  const versioned = entry?.versionedEntryId
    ? db.defaultTrackingEntries.find(row => row.id === entry.versionedEntryId && row.projectId === entry.projectId && row.metricId === "attendance")
    : undefined;
  const definition = entry && recordDefinition(entry, defaultMetricConfiguration(db, entry.projectId, "attendance"));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!entry || !editable || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      window.check(entry.date);
      const updatedAt = new Date().toISOString();
      if (entry.versionedEntryId) {
        if (!versioned) throw new Error("This attendance mark is no longer available.");
        const hasNotes = versioned.definition.parameters.some(field => field.id === "notes" && field.dataType === "text");
        const values = { ...versioned.values, status, ...(hasNotes ? { notes: notes.trim() } : {}) };
        validateVersionedValues(versioned.definition, values);
        await saveOperationalRecord("defaultTrackingEntries", { ...versioned, values, updatedAt });
      } else {
        await saveOperationalRecord("attendance", { ...entry, status, notes: notes.trim(), updatedAt });
      }
      toast.success("Attendance updated.");
      setEditing(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save attendance.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  if (editing && entry) return <Modal open title={`Edit attendance · ${employeeName}`} description={displayDate(date)}
    onClose={() => setEditing(false)} onBeforeClose={() => !submitting.current}
    hasUnsavedChanges={status !== entry.status || notes !== (entry.notes ?? "")}>
    <form className="record-form" onSubmit={save}>
      <EntryWindowNotice record={entry} date={date} />
      <fieldset disabled={window.locked || saving} className="metric-form-fields">
        <Field label="Attendance" required>
          <select required value={status} onChange={event => setStatus(event.target.value === "Absent" ? "Absent" : "Present")}>
            <option>Present</option><option>Absent</option>
          </select>
        </Field>
        {(!versioned || versioned.definition.parameters.some(field => field.id === "notes" && field.dataType === "text")) &&
          <Field label="Notes"><textarea rows={2} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} /></Field>}
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <ModalDismiss><Button type="button" variant="secondary" disabled={saving}>Cancel</Button></ModalDismiss>
        <Button type="submit" disabled={saving || window.locked}>{saving ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  </Modal>;

  return <Modal open title={title} description="Saved attendance for this employee." onClose={onClose}>
    <dl className="details">
      <div><dt>Employee</dt><dd>{employeeName}</dd></div>
      <div><dt>Date</dt><dd>{displayDate(date)}</dd></div>
      <div><dt>Attendance</dt><dd><Badge>{entry?.status ?? "Not recorded"}</Badge></dd></div>
      {entry?.notes && <div><dt>Notes</dt><dd>{entry.notes}</dd></div>}
      {entry && definition && defaultExtraParameters(definition).map(field => (
        <div key={field.id}><dt>{field.name}</dt><dd>{defaultTrackingValue(versioned?.values[field.id] ?? entry.trackingValues?.[field.id], field.dataType, field.unit)}</dd></div>
      ))}
    </dl>
    <RecordViewActions record={entry} onClose={onClose}
      onEdit={entry && editable ? () => { setStatus(entry.status); setNotes(entry.notes ?? ""); setError(""); setEditing(true); } : undefined}
      onDelete={entry && editable ? () => deleteOperationalRecord(entry.versionedEntryId ? "defaultTrackingEntries" : "attendance", entry.versionedEntryId ?? entry.id) : undefined}
      deleteTitle={`Delete attendance for ${employeeName} on ${displayDate(date)}?`} />
  </Modal>;
}

function AttendanceDayView({ projectId, date, entries, people, rosterKnown, statusFilter, onView }: {
  projectId: string; date: string; entries: TechnicalAttendance[]; people: AttendancePerson[]; rosterKnown: boolean;
  statusFilter?: "Present" | "Absent" | null; onView?: (person: AttendanceTablePerson) => void;
}) {
  const { db } = useStore();
  const marks = new Map(entries.map(entry => [entry.employeeId, entry]));
  const knownPeople = people.filter(person => marks.has(person.id) || (rosterKnown && person.status === "Active"))
    .sort(attendancePersonOrder);
  const knownIds = new Set(knownPeople.map(person => person.id));
  const employees: AttendanceTablePerson[] = [...knownPeople, ...entries.filter(entry => !knownIds.has(entry.employeeId)).map(entry => ({
    id: entry.employeeId, name: "Employee details unavailable", designation: "", unavailable: true,
  }))];
  const present = entries.filter(entry => entry.status === "Present").length;
  const absent = entries.filter(entry => entry.status === "Absent").length;
  const config = defaultMetricConfiguration(db, projectId, "attendance");
  return <div className="panel attendance-day-view">
    <h2>{displayDate(date)}</h2>
    {!statusFilter && <dl className="attendance-view-summary">
      <div><dt>Employees</dt><dd>{employees.length}</dd></div><div><dt>Present</dt><dd>{present}</dd></div>
      <div><dt>Absent</dt><dd>{absent}</dd></div>
      {rosterKnown && <div><dt>Not marked</dt><dd>{employees.length - entries.length}</dd></div>}
    </dl>}
    {statusFilter && !employees.length ? <p className="hint" role="status">No employees marked {statusFilter.toLowerCase()}.</p> :
    <AttendanceEmployeeTable people={employees} onView={onView} attendance={person => <Badge>{marks.get(person.id)?.status ?? "Not marked"}</Badge>}
      notes={person => {
        const entry = marks.get(person.id);
        const fields = entry ? defaultExtraParameters(recordDefinition(entry, config)) : [];
        return <>
          <span className="attendance-person-note">{entry?.notes || "—"}</span>
          {fields.length > 0 && <dl className="attendance-saved-fields">{fields.map(field =>
            <div key={field.id}><dt>{field.name}{field.unit ? ` (${field.unit})` : ""}</dt>
              <dd>{defaultTrackingValue(entry?.trackingValues?.[field.id], field.dataType, "")}</dd></div>
          )}</dl>}
        </>;
      }} />}
  </div>;
}
type DailyAttendanceProps = {
  projectId: string;
  date: string;
  people: AttendancePerson[];
  dateControl: React.ReactNode;
  refreshInPlace: boolean;
  onSaved: () => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
};
type SavedDay = Awaited<ReturnType<typeof readAttendanceDay>>;
type AttendanceDayChange =
  | { kind: "save"; id: string; entries: AttendanceMarkInput[] }
  | { kind: "clear"; id: string };

function DailyAttendance(props: DailyAttendanceProps) {
  const { projectId, date } = props;
  const { mode, supabase } = useStore();
  const [result, setResult] = useState<SavedDay | Error>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (mode !== "supabase") return;
    let current = true;
    void readAttendanceDay(supabase, projectId, date).then(
      day => { if (current) setResult(day); },
      error => {
        if (current) setResult(error instanceof Error ? error : new Error("Could not load attendance."));
      },
    );
    return () => { current = false; };
  }, [mode, supabase, projectId, date, attempt]);
  if (mode !== "supabase") return <DailyAttendanceEditor {...props} />;
  if (result instanceof Error) return <p className="form-error" role="alert">{result.message}{" "}
    <Button variant="secondary" onClick={() => { setResult(undefined); setAttempt(value => value + 1); }}>Retry</Button>
  </p>;
  if (!result) return <p role="status">Loading attendance…</p>;
  return <DailyAttendanceEditor {...props} baseline={result} />;
}

function DailyAttendanceEditor({
  projectId, date, people, dateControl, onSaved, onCancel, onDirtyChange, onBusyChange, refreshInPlace, baseline,
}: DailyAttendanceProps & { baseline?: SavedDay }) {
  const { db, readOnly, supabase, saveAttendanceDay, clearAttendanceDay } = useStore();
  const window = useEntryWindow();
  const [draft, setDraft] = useState<
    Record<string, { status: "Present" | "Absent"; notes: string; trackingValues?:TrackingValues }>
  >({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [markValidation, setMarkValidation] = useState(false);
  const [pending, setPending] = useState<AttendanceDayChange>();
  const [saveError, setSaveError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<SavedDay>();
  const [loadingLatest, setLoadingLatest] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const submitting = useRef(false);
  const attendanceFieldId = useId();
  const markId = (employeeId: string) => `${attendanceFieldId}-${employeeId}`;
  const legacyOnly=useLegacyHistory();
  const saved = baseline?.entries ?? db.attendance.filter(
    (r) => r.projectId === projectId && r.date === date,
  );
  const config = recordDefinition(saved[0] ?? {}, defaultMetricConfiguration(db, projectId, "attendance"));
  const changed = !!pending || attendanceChanged(draft, saved);
  useEffect(() => { onDirtyChange(changed); }, [changed, onDirtyChange]);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  const savedOnly = legacyOnly || (window.employee && entryWindowLocked({ date }, window.now));
  const employees = people
    .filter(
      (e) =>
        (savedOnly ? saved.some(r=>r.employeeId===e.id) : (e.status === "Active" || saved.some((r) => r.employeeId === e.id))),
    )
    .sort(attendancePersonOrder);
  const rowLocked = (id: string) => {
    if (readOnly) return true;
    if (!window.employee) return false;
    const record = saved.find(row => row.employeeId === id);
    return record ? entryWindowLocked(record, window.now) : entryWindowLocked({ date }, window.now);
  };
  const hasEditable = employees.some(e => !rowLocked(e.id));
  const get = (id: string) =>
    draft[id] ?? saved.find((r) => r.employeeId === id);
  const present = employees.filter((e) => get(e.id)?.status === "Present").length;
  const absent = employees.filter((e) => get(e.id)?.status === "Absent").length;
  const marked = present + absent;
  const fieldsDisabled = busy || !!pending || conflict;
  const canClear = !readOnly && saved.length > 0 && !saved.some(row => rowLocked(row.employeeId));
  const retryingClear = pending?.kind === "clear";
  async function submit(change: AttendanceDayChange) {
    if (submitting.current || readOnly || conflict) return;
    const retry = pending?.id === change.id;
    const scope = baseline ?? { projectId, date };
    const submission = baseline && { revision: baseline.revision, id: change.id, retry };
    submitting.current = true;
    setBusy(true);
    setSaveError("");
    if (baseline) setPending(change);
    try {
      if (change.kind === "clear") await clearAttendanceDay(scope.projectId, scope.date, submission, refreshInPlace);
      else await saveAttendanceDay(scope.projectId, scope.date, change.entries, submission, refreshInPlace);
      setPending(undefined);
      setDraft({});
      toast.success(change.kind === "save" ? "Attendance saved for " + displayDate(scope.date) + "."
        : retry ? "Attendance clear confirmed." : "Attendance cleared.");
      onSaved();
    } catch (error) {
      if (!baseline) {
        toast.error(error instanceof Error ? error.message : `Could not ${change.kind} attendance.`);
      } else if (error instanceof AttendanceDayRequestError && error.rejected) {
        setPending(undefined);
        setConflict(error.status === 409);
        setSaveError(error.status === 409 ? `${error.message} Your changes are still here.` : error.message);
      } else {
        setSaveError(`The ${change.kind} could not be confirmed. Retry the same submission to check whether it went through.`);
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  function save() {
    if (submitting.current || readOnly || conflict || retryingClear || (!pending && !hasEditable)) return;
    if (pending) {
      void submit(pending);
      return;
    }
    const entries: AttendanceMarkInput[] = [];
    try {
      for (const person of employees) {
        const mark = get(person.id);
        if (!mark?.status) {
          setMarkValidation(true);
          requestAnimationFrame(() => document.getElementById(markId(person.id))?.querySelector<HTMLButtonElement>("button:enabled")?.focus());
          return;
        }
        const previous = saved.find(row => row.employeeId === person.id);
        const trackingValues = mark.trackingValues ?? {};
        validateDefaultValues(recordDefinition(previous ?? {}, config), trackingValues, !previous);
        if (window.employee && (!previous || draft[person.id])) {
          const error = entryTimeError(previous, date, window.now);
          if (error) throw new Error(error);
        }
        entries.push({ employeeId: person.id, status: mark.status, notes: mark.notes ?? "", trackingValues });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Check the additional fields.");
      return;
    }
    setMarkValidation(false);
    void submit({ kind: "save", id: newId(), entries });
  }
  async function reviewLatest() {
    setLoadingLatest(true);
    setReviewError("");
    try {
      setLatest(await readAttendanceDay(supabase, projectId, date));
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : "Could not load the latest attendance.");
    } finally {
      setLoadingLatest(false);
    }
  }
  if (latest) return <>
    <p className="hint" role="status">Latest saved attendance. Your unsaved changes are still in the editor.</p>
    <AttendanceDayView projectId={projectId} date={date} people={people} rosterKnown={false}
      entries={savedAttendanceMarks({ ...db, attendance: latest.entries, defaultTrackingEntries: latest.configured }, projectId, date, date).entries} />
    <div className="form-actions"><Button variant="secondary" onClick={() => setLatest(undefined)}>Back to draft</Button></div>
  </>;
  if (!employees.length)
    return (
      <div className="panel attendance-panel">
        <div className="attendance-header">{dateControl}<Button variant="secondary" onClick={onCancel}>Cancel</Button></div>
        <Empty
          illustration={savedOnly ? undefined : "attendance"}
          title={savedOnly?"No saved attendance for this date.":"No employees yet."}
          action={savedOnly || readOnly ? undefined :
            <Link className="btn btn-primary" href="/employees">
              Add employee
            </Link>
          }
        />
      </div>
    );
  return (
    <>
      <div className="stats-grid four attendance-summary" aria-label="Attendance summary">
        <Stat label="Employees" value={employees.length} />
        <Stat label="Present" value={present} />
        <Stat label="Absent" value={absent} />
        <Stat label="Not marked" value={employees.length - marked} />
      </div>
      <div className="panel attendance-panel">
        <div className="attendance-header">
          {dateControl}
          <p className="attendance-header-status" role="status">
            {readOnly ? "Read-only for this site" : !hasEditable ? "Read-only" : Object.keys(draft).length ? "Unsaved changes" : ""}
          </p>
          <Button
            variant="secondary"
            disabled={fieldsDisabled || !hasEditable}
            onClick={() =>
              setDraft(
                Object.fromEntries(
                  employees.filter(e => !rowLocked(e.id)).map((e) => [
                    e.id,
                    { status: "Present", notes: get(e.id)?.notes ?? "", trackingValues:get(e.id)?.trackingValues ?? {} },
                  ]),
                ),
              )
            }
          >
            <Check size={16} />
            Mark all present
          </Button>
        </div>
        <AttendanceEmployeeTable people={employees} attendance={e => <>
              <div
                id={markId(e.id)}
                className="attendance-toggle"
                role="group"
                aria-describedby={markValidation && !get(e.id)?.status ? `${markId(e.id)}-error` : undefined}
                aria-label={`Attendance for ${e.name}`}
              >
                {(["Present", "Absent"] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    disabled={fieldsDisabled || rowLocked(e.id)}
                    aria-pressed={get(e.id)?.status === status}
                    data-attendance-status={status.toLowerCase()}
                    onClick={() => setDraft(current => {
                      if (!saved.some(row => row.employeeId === e.id) && get(e.id)?.status === status) {
                        const next = { ...current }; delete next[e.id]; return next;
                      }
                      return { ...current, [e.id]: { status, notes: get(e.id)?.notes ?? "",trackingValues:get(e.id)?.trackingValues ?? {} } };
                    })}
                  >
                    {status}
                  </button>
                ))}
              </div>
              {markValidation && !get(e.id)?.status && <small className="field-error" id={`${markId(e.id)}-error`}>Choose Present or Absent.</small>}
              <EntryWindowNotice record={saved.find(row => row.employeeId === e.id)} date={date} />
          </>} notes={e => {
            const original = saved.find(row => row.employeeId === e.id);
            const definition = recordDefinition(original ?? {}, config);
            return <>
              <input readOnly={conflict || !!pending} disabled={busy || rowLocked(e.id)} aria-label={`Notes for ${e.name}`} placeholder="Add a note…"
                value={get(e.id)?.notes ?? ""} maxLength={2000} onChange={event => {
                  const current = get(e.id);
                  if (!current) { toast.error("Choose Present or Absent first."); return; }
                  const notes = event.target.value;
                  setDraft(previous => ({ ...previous, [e.id]: { ...current, notes } }));
                }} />
              {defaultExtraParameters(definition).length > 0 && <fieldset disabled={fieldsDisabled || rowLocked(e.id)} className="attendance-additional-fields">
                <DefaultTrackingFields config={definition} prefix={`${e.name} · `} values={get(e.id)?.trackingValues ?? {}} isNew={!original} onChange={values => {
                  const current = get(e.id);
                  if (!current) { toast.error("Choose Present or Absent first."); return; }
                  setDraft(previous => ({ ...previous, [e.id]: { ...current, trackingValues: values } }));
                }} />
              </fieldset>}
            </>;
          }} />
        {saveError && <p className="form-error" role="alert">{saveError}</p>}
        {conflict && <Button variant="secondary" disabled={loadingLatest} onClick={() => void reviewLatest()}>
          {loadingLatest ? "Loading attendance…" : "Review latest attendance"}
        </Button>}
        {reviewError && <p className="form-error" role="alert">{reviewError}</p>}
        <div className="attendance-footer">
          <span className="attendance-marked-count">{marked} of {employees.length} marked</span>
          {saved.length > 0 && (
            <Button disabled={busy || readOnly || conflict || (!retryingClear && (!!pending || !canClear))} variant="ghost"
              onClick={() => pending?.kind === "clear" ? void submit(pending) : setConfirm(true)}>
              <Trash2 size={15} />
              {retryingClear ? busy ? "Clearing…" : "Retry clear" : "Clear day"}
            </Button>
          )}
          <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy || conflict || retryingClear || (!pending && !hasEditable)}>
            <Save size={16} />
            {busy && !retryingClear ? "Saving…" : pending?.kind === "save" ? "Retry save" : "Save attendance"}
          </Button>
        </div>
      </div>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Clear this day’s attendance?"
        description="All standard attendance marks for this site and date will be deleted. Employee records remain."
        busy={busy}
        onConfirm={() => {
          if (submitting.current || !canClear || conflict || pending) return;
          setConfirm(false);
          void submit({ kind: "clear", id: newId() });
        }}
      />
    </>
  );
}
