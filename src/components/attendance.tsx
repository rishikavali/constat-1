"use client";
import { DateInput } from "./date-input";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { businessDay, entryTimeError, entryWindowLocked } from "@/lib/entry-edit-window";
import { projectVersionedEntries, recordDefinition, validateVersionedValues } from "@/lib/versioned-tracking";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, CircleMinus, Save, Trash2, Plus, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { defaultExtraParameters, defaultMetricConfiguration, validateDefaultValues, type TrackingValues } from "@/lib/default-tracking";
import { useLegacyHistory } from "./tracking-display";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { defaultTrackingValue } from "./tracking-display";
import { employeeTypeOf, type TechnicalAttendance, type TechnicalEmployee } from "@/lib/models";
import { createClient } from "@/lib/supabase/client";
import { displayDate } from "@/lib/format";
import { canWrite } from "@/lib/permissions";
import { attendanceDayGroups, attendanceDays, type AttendanceDay } from "@/lib/attendance-days";
import { savedAttendanceMarks } from "@/lib/attendance-overview";
import { useStore } from "./store";
import { attendanceChanged } from "@/lib/unsaved-changes";
import { Badge, Button, Confirm, Empty, Field, Modal, PageHeading, SearchInput, Stat, Table, UnsavedChangesPrompt } from "./ui";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { RecordViewActions } from "./record-view-actions";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useReportEntryLink } from "./report-entry-link";
import { withReportingPeriod } from "@/lib/reporting-period";
type AttendancePerson = Pick<TechnicalEmployee, "id" | "name" | "designation" | "employeeType" | "status">;
export function AttendancePage({ projectId }: { projectId: string }) {
  const searchParams = useSearchParams();
  const employeeId = searchParams.get("employeeId") ?? "";
  const request = useReportEntryLink(projectId);
  const [date, setDate] = useState(request.date ?? businessDay());
  const [individualDate, setIndividualDate] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [localMode, setMode] = useState<"list" | "view" | "mark">("list");
  const [openedDate, setOpenedDate] = useState(date);
  const [markDirty, setMarkDirty] = useState(false);
  const [markBusy, setMarkBusy] = useState(false);
  const [pendingDismiss, setPendingDismiss] = useState<{ kind: "close" } | { kind: "date"; date: string } | null>(null);
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("viewDate");
    if (requested && /^\d{4}-\d{2}-\d{2}$/.test(requested)) {
      queueMicrotask(() => {
        if (employeeId) setIndividualDate(requested);
        else { setDate(requested); setMode("view"); }
      });
    }
  }, [employeeId]);

  const { db, readOnly, role, mode: storeMode, repo, workspace, trackingViewMetricIds, trackingMetricIds } = useStore();
  const needsRoster = role === "Employee" &&
    !(trackingViewMetricIds?.includes("employees") && trackingViewMetricIds?.includes("non-technical-employees"));
  const [rosterRequest, setRosterRequest] = useState(0);
  const rosterScope = `${workspace.authUser?.id ?? ""}:${projectId}`;
  const [cloudRoster, setCloudRoster] = useState<{ scope: string; people: AttendancePerson[]; error: string } | null>(null);
  useEffect(() => {
    if (!needsRoster || storeMode !== "supabase") return;
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await createClient().rpc("attendance_employee_roster", { target_project_id: projectId });
        if (cancelled) return;
        setCloudRoster({
          scope: rosterScope,
          people: (data ?? []).map(row => ({
            id: row.id,
            name: row.name,
            designation: row.designation,
            employeeType: row.employee_type === "non_technical" ? "Non-Technical" : "Technical",
            status: row.status === "active" ? "Active" : "Inactive",
          })),
          error: error?.message ?? "",
        });
      } catch (error) {
        if (!cancelled) setCloudRoster({ scope: rosterScope, people: [], error: error instanceof Error ? error.message : "Could not load employees." });
      }
    })();
    return () => { cancelled = true; };
  }, [needsRoster, storeMode, projectId, rosterScope, rosterRequest]);
  const rosterLoading = needsRoster && storeMode === "supabase" && cloudRoster?.scope !== rosterScope;
  const rosterError = needsRoster && storeMode === "supabase" && cloudRoster?.scope === rosterScope ? cloudRoster.error : "";
  const people: AttendancePerson[] = needsRoster
    ? storeMode === "supabase" ? cloudRoster?.scope === rosterScope ? cloudRoster.people : [] : repo.attendanceRoster(projectId)
    : (employeeId ? projectVersionedEntries(db).employees : db.employees).filter(employee => employee.projectId === projectId);
  const { from, to, outsideBoundary, minimumDate, period } = useReportingPeriod();
  const attendanceRecords = employeeId
    ? savedAttendanceMarks(db, projectId, "", "").entries
    : db.attendance;
  const filteredPerson = employeeId ? people.find(person => person.id === employeeId) : undefined;
  const employeeName = filteredPerson?.name ?? "Saved employee";
  const validEmployee = !employeeId || !!filteredPerson || attendanceRecords.some(row => row.employeeId === employeeId && row.projectId === projectId);
  const allDays = validEmployee ? attendanceDays(attendanceRecords, projectId, "", "") : [];
  const periodDays = validEmployee ? attendanceDays(attendanceRecords, projectId, from, to, outsideBoundary) : [];
  const savedStatus = (day: AttendanceDay) => day.entries.find(entry => entry.employeeId === employeeId)?.status ?? "Not recorded";
  const query = search.trim().toLowerCase();
  const days = query ? periodDays.filter(day => [day.date, displayDate(day.date), employeeId ? savedStatus(day) : ""]
    .some(text => text.toLowerCase().includes(query))) : periodDays;
  const fullRoster = !rosterLoading && !rosterError && (role !== "Employee" ||
    Boolean(trackingViewMetricIds?.includes("employees") && trackingViewMetricIds?.includes("non-technical-employees")));
  const selected = attendanceRecords.filter(row => row.projectId === projectId && row.date === date &&
    (!employeeId || row.employeeId === employeeId));
  const canEdit = !readOnly && canWrite(role, "attendance") &&
    (trackingMetricIds == null || trackingMetricIds.includes("attendance"));
  const mode = canEdit && request.date && localMode === "list" ? "mark" : localMode;
  useEffect(() => { window.scrollTo(0, 0); }, [mode]);
  const closeMark = () => { setMode("list"); request.dismiss(); };
  const individualMark = employeeId && individualDate && validEmployee
    ? attendanceRecords.find(row => row.projectId === projectId && row.employeeId === employeeId && row.date === individualDate)
    : undefined;
  const openMark = (nextDate: string) => {
    setDate(nextDate);
    setOpenedDate(nextDate);
    setMarkDirty(false);
    setMode("mark");
  };
  const beforeMarkClose = () => {
    if (markBusy) return false;
    if (markDirty || date !== openedDate) {
      setPendingDismiss({ kind: "close" });
      return false;
    }
    return true;
  };
  const requestMarkClose = () => { if (beforeMarkClose()) closeMark(); };
  const openDay = (day: AttendanceDay, nextMode: "view" | "mark") => {
    if (nextMode === "mark") openMark(day.date);
    else if (employeeId) setIndividualDate(day.date);
    else { setDate(day.date); setMode(nextMode); }
  };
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
          <Button variant="secondary" onClick={() => setMode("list")}><ArrowLeft size={16} />Back to records</Button>
        </div> : undefined}
      />}
      {employeeId && <div className="attendance-employee-filter">
        <span role="status">Employee: <strong>{employeeName}</strong></span>
        <Link href={withReportingPeriod("/attendance", period)} scroll={false}>Clear filter</Link>
      </div>}
      <div hidden={mode !== "list"}>
        <Table
          key={`${projectId}:${employeeId}:${from}:${to}:${search}`}
          className="attendance-days-table workforce-register-table work-value-table"
          rows={days}
          rowView={{ label: day => employeeId ? `View attendance for ${employeeName} on ${displayDate(day.date)}` : "View record",
            open: day => openDay(day, "view") }}
          showAdditionalFields={false}
          recordList={{ totalCount: viewableRecordCount(allDays, minimumDate), periodCount: periodDays.length,
            onClear: () => setSearch(""), onChangePeriod: openReportingPeriodSelector }}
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
      {mode === "view" && (rosterLoading ? <p role="status">Loading attendance details…</p> : rosterError ? <p role="alert">Attendance details could not be loaded: {rosterError} <Button variant="secondary" onClick={() => { setCloudRoster(null); setRosterRequest(value => value + 1); }}>Retry</Button></p> : <>
        <AttendanceDayView projectId={projectId} date={date} entries={selected} people={people}
          rosterKnown={fullRoster && date === businessDay()} />
        <RecordViewActions record={{ date }} onClose={() => setMode("list")}
          onEdit={canEdit ? () => openMark(date) : undefined} />
      </>)}
      {individualDate && employeeId && validEmployee && <IndividualAttendanceRecord
        key={`${projectId}:${employeeId}:${individualDate}`}
        date={individualDate} employeeName={employeeName} entry={individualMark} editable={canEdit}
        onClose={() => setIndividualDate(null)} />}
      {mode === "mark" && <Modal open title={selected.length ? "Edit attendance" : "Mark attendance"} onBeforeClose={beforeMarkClose} onClose={closeMark} className="attendance-mark-modal">{rosterLoading ? <p role="status">Loading employees…</p> : rosterError ? <p role="alert">Employees could not be loaded: {rosterError} <Button variant="secondary" onClick={() => { setCloudRoster(null); setRosterRequest(value => value + 1); }}>Retry</Button></p> : <DailyAttendance
        key={`${projectId}:${date}`}
        projectId={projectId}
        date={date}
        people={people}
        onSaved={closeMark}
        onCancel={requestMarkClose}
        onDirtyChange={setMarkDirty}
        onBusyChange={setMarkBusy}
        dateControl={<div className="attendance-date-field"><DateInput label="Attendance date" required value={date} onChange={next => {
          if (!next || next === date) return;
          if (markDirty) setPendingDismiss({ kind: "date", date: next });
          else setDate(next);
        }} /></div>}
      />}</Modal>}
      <UnsavedChangesPrompt open={pendingDismiss !== null} onStay={() => setPendingDismiss(null)}
        onDiscard={() => {
          if (pendingDismiss?.kind === "date") setDate(pendingDismiss.date);
          else closeMark();
          setPendingDismiss(null);
        }} />
    </div>
  );
}
function IndividualAttendanceRecord({ date, employeeName, entry, editable, onClose }: {
  date: string; employeeName: string; entry?: TechnicalAttendance; editable: boolean; onClose: () => void;
}) {
  const { db, saveOperationalRecord, deleteOperationalRecord } = useStore();
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState(entry?.status ?? "Present");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const window = useEntryWindow(entry, !!entry && editable);
  const title = `${employeeName} · ${displayDate(date)}`;
  const versioned = entry?.versionedEntryId
    ? db.defaultTrackingEntries.find(row => row.id === entry.versionedEntryId && row.projectId === entry.projectId && row.metricId === "attendance")
    : undefined;
  const definition = entry && recordDefinition(entry, defaultMetricConfiguration(db, entry.projectId, "attendance"));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!entry || !editable || saving) return;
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
      setSaving(false);
    }
  }

  if (editing && entry) return <Modal open title={`Edit attendance · ${employeeName}`} description={displayDate(date)}
    onClose={() => setEditing(false)} onBeforeClose={() => !saving}>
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
        <Button type="button" variant="secondary" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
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

function AttendanceDayView({projectId,date,entries,people,rosterKnown}:{projectId:string;date:string;entries:TechnicalAttendance[];people:AttendancePerson[];rosterKnown:boolean}) {
  const { db } = useStore();
  const employees = new Map(people.map(e => [e.id,e]));
  const config = defaultMetricConfiguration(db,projectId,"attendance");
  const day: AttendanceDay = { id: date, date, entries, present: entries.filter(entry => entry.status === "Present").length, absent: entries.filter(entry => entry.status === "Absent").length };
  const groups = attendanceDayGroups(day, people, rosterKnown);
  const totalEmployees = rosterKnown ? people.filter(person => person.status === "Active" || entries.some(entry => entry.employeeId === person.id)).length : entries.length;
  const notMarked = (groups.technical.notMarked ?? 0) + (groups.nonTechnical.notMarked ?? 0);
  return <div className="panel attendance-day-view">
    <h2>{displayDate(date)}</h2>
    <dl className="attendance-view-summary">
      <div><dt>Employees</dt><dd>{totalEmployees}</dd></div><div><dt>Present</dt><dd>{day.present}</dd></div>
      <div><dt>Absent</dt><dd>{day.absent}</dd></div>
      {rosterKnown && <div><dt>Not marked</dt><dd>{notMarked}</dd></div>}
    </dl>
    {(["Technical", "Non-Technical"] as const).map(group => {
      const members = people.filter(person => employeeTypeOf(person) === group &&
        (entries.some(entry => entry.employeeId === person.id) || (rosterKnown && person.status === "Active")))
        .sort((a, b) => a.name.localeCompare(b.name));
      const summary = group === "Technical" ? groups.technical : groups.nonTechnical;
      return <section className="attendance-view-group" key={group}>
      <div className="attendance-view-group-heading"><h3>{group === "Technical" ? "Technical employees" : "Non-Technical employees"} <span>({members.length})</span></h3>
        <span>{summary.present} present · {summary.absent} absent{summary.notMarked ? ` · ${summary.notMarked} not marked` : ""}</span></div>
      {members.map(person => {
        const entry = entries.find(row => row.employeeId === person.id);
        const definition = entry ? recordDefinition(entry,config) : config;
        return <div className="attendance-day-person" key={person.id}>
          <div><strong>{person.name}</strong><small>{person.designation}</small>{entry?.notes && <p className="attendance-person-note">{entry.notes}</p>}</div>
          {entry ? <Badge>{entry.status}</Badge> : <span className="attendance-view-status"><CircleMinus size={15} aria-hidden="true" />Not marked</span>}
          {entry && !!defaultExtraParameters(definition).length && <dl>{defaultExtraParameters(definition).map(field => <div key={field.id}><dt>{field.name}{field.unit ? ` (${field.unit})` : ""}</dt><dd>{defaultTrackingValue(entry.trackingValues?.[field.id],field.dataType,"")}</dd></div>)}</dl>}
        </div>;
      })}
      {!members.length && <p className="hint">No employees in this group.</p>}
    </section>;
    })}
    {entries.some(entry => !employees.has(entry.employeeId)) && <section className="attendance-view-group">
      <div className="attendance-view-group-heading"><h3>Classification unavailable</h3><span>Saved marks retained</span></div>
      {entries.filter(entry => !employees.has(entry.employeeId)).map(entry => <div className="attendance-day-person" key={entry.id}>
        <div><strong>Employee details unavailable</strong><small>Saved attendance retained</small>{entry.notes && <p className="attendance-person-note">{entry.notes}</p>}</div>
        <Badge>{entry.status}</Badge>
      </div>)}
    </section>}
  </div>;
}
function DailyAttendance({
  projectId,
  date,
  people,
  dateControl,
  onSaved,
  onCancel,
  onDirtyChange,
  onBusyChange,
}: {
  projectId: string;
  date: string;
  people: AttendancePerson[];
  dateControl: React.ReactNode;
  onSaved: () => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { db, readOnly, saveAttendanceDay, clearAttendanceDay } = useStore();
  const window = useEntryWindow();
  const [draft, setDraft] = useState<
    Record<string, { status: "Present" | "Absent"; notes: string; trackingValues?:TrackingValues }>
  >({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const config=recordDefinition(db.attendance.find(row=>row.projectId===projectId&&row.date===date)??{},defaultMetricConfiguration(db,projectId,"attendance"));
  const legacyOnly=useLegacyHistory();
  const saved = db.attendance.filter(
    (r) => r.projectId === projectId && r.date === date,
  );
  const changed = attendanceChanged(draft, saved);
  useEffect(() => { onDirtyChange(changed); }, [changed, onDirtyChange]);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  const savedOnly = legacyOnly || (window.employee && entryWindowLocked({ date }, window.now));
  const employees = people
    .filter(
      (e) =>
        (savedOnly ? saved.some(r=>r.employeeId===e.id) : (e.status === "Active" || saved.some((r) => r.employeeId === e.id))),
    )
    .sort(
      (a, b) =>
        employeeTypeOf(a).localeCompare(employeeTypeOf(b)) * -1 ||
        a.name.localeCompare(b.name),
    );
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
  async function save() {
    const entries = employees.map((e) => ({
      employeeId: e.id,
      status: get(e.id)?.status,
      notes: get(e.id)?.notes ?? "",
      trackingValues: get(e.id)?.trackingValues ?? {},
    }));
    if (entries.some((e) => !e.status)) {
      toast.error("Mark Present or Absent for every employee before saving.");
      return;
    }
    if (busy || readOnly || !hasEditable) return;
    try {for(const entry of entries)validateDefaultValues(recordDefinition(saved.find(row=>row.employeeId===entry.employeeId)??{},config),entry.trackingValues,!saved.some(row=>row.employeeId===entry.employeeId));}
    catch(e){toast.error(e instanceof Error?e.message:"Check the additional fields.");return;}
    setBusy(true);
    try {
      if (window.employee) for (const entry of entries) {
        const previous = saved.find(row => row.employeeId === entry.employeeId);
        if (previous && !draft[entry.employeeId]) continue;
        const error = entryTimeError(previous, date, window.now);
        if (error) throw new Error(error);
      }
      await saveAttendanceDay(
        date,
        entries as {
          employeeId: string;
          status: "Present" | "Absent";
          notes: string;
          trackingValues?:TrackingValues;
        }[],
      );
      setDraft({});
      toast.success("Attendance saved for " + displayDate(date) + ".");
      onSaved();
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not save attendance.",
      );
    } finally {
      setBusy(false);
    }
  }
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
            disabled={!hasEditable}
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
        {(["Technical", "Non-Technical"] as const).map(group => {
          const members = employees.filter(employee => employeeTypeOf(employee) === group);
          const markedInGroup = members.filter(employee => get(employee.id)?.status).length;
          return <section className="attendance-form-group" key={group}>
            <div className="attendance-group-heading"><h3>{group === "Technical" ? "Technical employees" : "Non-Technical employees"}</h3><span>{members.length} {members.length === 1 ? "employee" : "employees"} · {markedInGroup} of {members.length} marked</span></div>
            <div className="attendance-columns" aria-hidden="true"><span>Employee</span><span>Attendance</span><span>Notes</span></div>
            {members.length === 0 && <p className="attendance-empty-group">No employees in this group.</p>}
            {members.map((e) => (
          <div className="attendance-row" key={e.id}>
            <div className="person">
              <span className="avatar">
                {e.name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <div>
                <strong>{e.name}</strong>
                <small>
                  {e.designation}
                  {e.status === "Inactive" ? " · Inactive" : ""}
                </small>
                <EntryWindowNotice record={saved.find(row => row.employeeId === e.id)} date={date}/>
              </div>
            </div>

            <div className="attendance-controls">
              <div
                className="attendance-toggle"
                role="group"
                aria-label={`Attendance for ${e.name}`}
              >
                {(["Present", "Absent"] as const).map((status) => (
                  <button
                    key={status}
                    disabled={rowLocked(e.id)}
                    aria-pressed={get(e.id)?.status === status}
                    className={get(e.id)?.status === status ? "selected" : ""}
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
              <input
                disabled={rowLocked(e.id)}
                aria-label={`Notes for ${e.name}`}
                placeholder="Add a note…"
                value={get(e.id)?.notes ?? ""}
                maxLength={2000}
                onChange={(ev) => {
                  const current = get(e.id);
                  if (!current) {
                    toast.error("Choose Present or Absent first.");
                    return;
                  }
                  setDraft({
                    ...draft,
                    [e.id]: { ...current, status: current.status, notes: ev.target.value },
                  });
                }}
              />
            </div>
            <fieldset disabled={rowLocked(e.id)} className="attendance-additional-fields" style={{border:0, padding:0, margin:0}}>
              <DefaultTrackingFields config={recordDefinition(saved.find(row=>row.employeeId===e.id)??{},config)} prefix={`${e.name} · `} values={get(e.id)?.trackingValues??{}} isNew={!saved.some(row=>row.employeeId===e.id)} onChange={values=>{
                const current=get(e.id);if(!current){toast.error("Choose Present or Absent first.");return;}
                setDraft({...draft,[e.id]:{...current,status:current.status,notes:current.notes,trackingValues:values}});
              }}/>
            </fieldset>
          </div>
            ))}
          </section>;
        })}
        <div className="attendance-footer">
          <span className="attendance-marked-count">{marked} of {employees.length} marked</span>
          {saved.length > 0 && (
            <Button disabled={readOnly || saved.some(row => rowLocked(row.employeeId))} variant="ghost" onClick={() => setConfirm(true)}>
              <Trash2 size={15} />
              Clear day
            </Button>
          )}
          <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} disabled={busy || !hasEditable}>
            <Save size={16} />
            {busy ? "Saving…" : "Save attendance"}
          </Button>
        </div>
      </div>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Clear this day’s attendance?"
        description="All technical and non-technical attendance for this project and date will be deleted. Employee records remain."
        busy={busy}
        onConfirm={() =>
          void (async () => {
            if (busy || readOnly) return;
            setBusy(true);
            try {
              await clearAttendanceDay(date);
              setDraft({});
              setConfirm(false);
              toast.success("Attendance cleared.");
              onSaved();
            } catch (e) {
              toast.error(
                e instanceof Error ? e.message : "Could not clear attendance.",
              );
            } finally {
              setBusy(false);
            }
          })()
        }
      />
    </>
  );
}
