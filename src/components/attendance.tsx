"use client";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { businessDay, entryTimeError, entryWindowLocked } from "@/lib/entry-edit-window";
import { recordDefinition } from "@/lib/versioned-tracking";
import { useState } from "react";
import Link from "next/link";
import { Check, Save, Users, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { defaultMetricConfiguration, validateDefaultValues, type TrackingValues } from "@/lib/default-tracking";
import { useLegacyHistory } from "./tracking-display";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { TrackingFieldLabel } from "./tracking-display";
import { employeeTypeOf } from "@/lib/models";
import { number, displayDate } from "@/lib/format";
import { useStore } from "./store";
import { Button, Confirm, Empty, PageHeading, Stat } from "./ui";
export function AttendancePage({ projectId }: { projectId: string }) {
  const [date, setDate] = useState(businessDay());
  return (
    <>
      <PageHeading
        title="Daily Attendance"
        description="Mark technical and non-technical employees for the selected day and save together."
        action={
          <Link className="btn btn-secondary" href="/employees">
            <Users size={16} />
            Manage employees
          </Link>
        }
      />
      <div className="filters">
        <label className="inline-field">
          <TrackingFieldLabel label="Attendance date"/>
          <input
            aria-label="Attendance date"
            type="date"
            required
            value={date}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </label>
      </div>
      <DailyAttendance
        key={`${projectId}:${date}`}
        projectId={projectId}
        date={date}
      />
    </>
  );
}
function DailyAttendance({
  projectId,
  date,
}: {
  projectId: string;
  date: string;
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
  const savedOnly = legacyOnly || (window.employee && entryWindowLocked({ date }, window.now));
  const employees = db.employees
    .filter(
      (e) =>
        e.projectId === projectId &&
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
  const present = saved.filter((r) => r.status === "Present").length,
    absent = saved.filter((r) => r.status === "Absent").length;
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
      <div className="panel">
        <Empty
          illustration={savedOnly ? undefined : "employees"}
          title={savedOnly?"No saved attendance for this date.":"No employees yet."}
          action={savedOnly ? undefined :
            <Link className="btn btn-primary" href="/employees">
              Add employee
            </Link>
          }
        />
      </div>
    );
  return (
    <>
      <div className="stats-grid four">
        <Stat label="Present" value={present} detail="Saved attendance" />
        <Stat label="Absent" value={absent} detail="Saved attendance" />
        <Stat
          label="Total employees"
          value={employees.length}
          detail={`${employees.length - present - absent} not marked`}
        />
        <Stat
          label="Attendance"
          value={`${number(present + absent ? (present / (present + absent)) * 100 : 0)}%`}
          detail="Present / marked employees"
        />
      </div>
      {window.employee && entryWindowLocked({ date }, window.now) && !saved.length && <p className="info-note">Employees can create attendance only for today or yesterday in Asia/Kolkata.</p>}
      <div className="panel attendance-panel">
        <div className="attendance-header">
          <div>
            <h2>{displayDate(date)}</h2>
            <p>
              {Object.keys(draft).length
                ? "You have unsaved attendance changes."
                : saved.length
                  ? readOnly ? "Saved attendance · read-only" : "Saved attendance · edit below to update"
                  : "No attendance saved for this date."}
            </p>
          </div>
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
        {employees.map((e) => (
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
                  {employeeTypeOf(e)} · {e.designation}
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
                    onClick={() =>
                      setDraft({
                        ...draft,
                        [e.id]: { status, notes: get(e.id)?.notes ?? "",trackingValues:get(e.id)?.trackingValues ?? {} },
                      })
                    }
                  >
                    {status}
                  </button>
                ))}
              </div>
              <input
                disabled={rowLocked(e.id)}
                aria-label={`Notes for ${e.name}`}
                placeholder="Notes (optional)"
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
        <div className="attendance-footer">
          {saved.length > 0 && (
            <Button disabled={readOnly || saved.some(row => rowLocked(row.employeeId))} variant="ghost" onClick={() => setConfirm(true)}>
              <Trash2 size={15} />
              Clear day
            </Button>
          )}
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
