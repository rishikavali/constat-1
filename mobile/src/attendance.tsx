import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { Plus } from "lucide-react-native";
import type { AttendanceDay, AttendanceInput, AttendanceSave, AttendanceStatus, Mark, RegisterColumn, RegisterRow, Site } from "../shared/contracts";
import { errorMessage, MobileApi, RequestError, useResource } from "./client";
import { useLocalDraft, type FormGuard } from "./draft";
import { attendanceStamp, type AttendanceDraft } from "./draft-model";
import { recoverAttendance } from "./draft-recovery";
import type { DraftStorage } from "./draft-storage";
import { DateBar, formatDay } from "./dates";
import { displayField, FieldInput } from "./fields";
import { matchesRegister, RegisterHeader, RegisterTable, RegisterToolbar, WorkspaceFootnote } from "./register";
import { Button, Card, Copy, Failure, FieldLabel, FormActions, Loading, Notice, Page, Sheet, Title, ui, useTheme } from "./ui";

type Row = AttendanceDay["rows"][number];
const columns: RegisterColumn[] = [
  { key: "name", label: "Employee", width: 124, primary: true },
  { key: "designation", label: "Designation", width: 112 },
  { key: "status", label: "Attendance", width: 100, status: true },
];

function statusLabel(mark: AttendanceStatus | undefined) {
  return mark === "present" ? "Present" : mark === "absent" ? "Absent" : "Not marked";
}

export function Attendance({ api, site, today, day, selectDay, onGuard, openConfigured, store, restored, recoveredSave }: {
  api: MobileApi; site: Site; today: string; day: string; selectDay: (day: string) => void;
  onGuard: FormGuard; store: DraftStorage; restored?: AttendanceDraft; recoveredSave?: boolean;
  openConfigured: (id?: string) => void;
}) {
  const color = useTheme();
  const path = api.sitePath(site.id, "attendance", day);
  const resource = useResource<AttendanceDay>(api, path);
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<Row>();
  const [savedResult, setSavedResult] = useState<AttendanceDay>();
  const [draft, setDraft] = useState<Record<string, Mark>>(restored?.marks ?? {});
  const [starting, setStarting] = useState<Pick<AttendanceDraft, "key" | "baseline" | "revision"> | undefined>(restored);
  const [editing, setEditing] = useState(!!restored);
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState(!!recoveredSave);
  const [saveError, setSaveError] = useState("");
  const [saveBlocked, setSaveBlocked] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [validation, setValidation] = useState<string>();
  const submitting = useRef(false);
  const sheet = savedResult ?? resource.data;
  const snapshot = useMemo<AttendanceDraft | undefined>(() => starting ? {
    kind: "attendance", key: starting.key, siteId: site.id, metric: "attendance", label: sheet?.label ?? "Daily Attendance",
    date: day, baseline: starting.baseline, revision: starting.revision, marks: draft, submitted: restored?.submitted,
  } : undefined, [day, draft, restored?.submitted, sheet?.label, site.id, starting]);
  const dirty = Object.keys(draft).length > 0;
  const recovery = useLocalDraft(store, snapshot, dirty);
  const hasDraft = dirty || !!recovery.pending;
  const changed = !!starting && !!sheet && (
    !!starting.revision && sheet.revision !== starting.revision || attendanceStamp(sheet) !== starting.baseline);
  const needsReview = editing && !starting?.revision;
  const inputDisabled = busy || !!recovery.pending || needsReview || saveBlocked;
  useEffect(() => { onGuard(hasDraft, busy, recovery.discard); }, [hasDraft, busy, onGuard, recovery.discard]);
  useEffect(() => () => onGuard(false, false), [onGuard]);

  const markFor = (row: Row) => editing && sheet?.canEdit ? draft[row.employeeId] ?? row.saved : row.saved;
  const rows = sheet?.rows ?? [];
  const marked = rows.filter(row => markFor(row)).length;

  function changeRow(row: Row, mark: Mark) {
    setDraft(current => ({ ...current, [row.employeeId]: mark }));
    setValidation(undefined);
    setSaveError("");
  }

  function closeEditor() {
    recovery.reset();
    setStarting(undefined);
    setEditing(false);
    setDraft({});
    setSaveError("");
    setSaveBlocked(false);
    setReviewing(false);
    setValidation(undefined);
  }

  async function save() {
    if (submitting.current || !sheet?.canEdit || !snapshot?.revision || changed || saveBlocked || reviewing) return;
    const revision = snapshot.revision;
    const entries: AttendanceInput[] = recovery.pending ?? [];
    if (!recovery.pending) for (const row of sheet.rows) {
      const mark = markFor(row);
      if (!mark) {
        setValidation(row.employeeId);
        setSaveError("Choose Present or Absent for " + row.name + ".");
        return;
      }
      const missing = row.saved === null && row.definition.fields.find(field => field.required && !mark.values[field.id]?.trim());
      if (missing) {
        setValidation(row.employeeId);
        setSaveError(row.name + " · " + missing.name + " is required.");
        return;
      }
      entries.push({ employeeId: row.employeeId, ...mark });
    }
    submitting.current = true;
    onGuard(hasDraft, true, recovery.discard);
    setBusy(true);
    setSaveError("");
    try {
      const body: AttendanceSave = { revision, submissionId: snapshot.key, entries };
      const result = await recovery.commit({ ...snapshot, submitted: entries },
        () => recovery.pending ? recoverAttendance(api, { ...snapshot, submitted: recovery.pending }) : Promise.resolve(undefined),
        () => api.request<AttendanceDay>(path, { method: "PUT", body }));
      setSavedResult(result);
      closeEditor();
      setSavedNotice(true);
    } catch (error) {
      const blocked = error instanceof RequestError && (error.status === 409 || error.status === 403);
      setSaveBlocked(blocked);
      setSaveError(errorMessage(error) + (blocked && hasDraft ? " Your draft is still on this device." : ""));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const cancel = () => hasDraft ? Alert.alert("Discard changes?", "Your unsaved attendance marks will be cleared.", [
    { text: "Keep editing", style: "cancel" },
    { text: "Discard", style: "destructive", onPress: () => {
      if (submitting.current) return;
      submitting.current = true;
      onGuard(hasDraft, true, recovery.discard);
      setBusy(true);
      void recovery.discard().then(closeEditor, error => setSaveError(errorMessage(error))).finally(() => {
        submitting.current = false;
        setBusy(false);
      });
    } },
  ]) : closeEditor();

  function reviewSaved() {
    store.flush();
    setReviewing(true);
    setSavedResult(undefined);
    resource.retry();
  }

  function adoptReviewedRevision() {
    if (!starting || starting.revision || !sheet?.revision || !sheet.canEdit || changed) return;
    recovery.reset();
    setStarting({ ...starting, revision: sheet.revision });
    setReviewing(false);
    setSaveBlocked(false);
    setSaveError("");
  }

  const hasFeedback = recovery.storageWarning || recovery.pending && !busy || saveError;
  if (editing && sheet?.canEdit && !changed && !reviewing) {
    return <Page footer={<FormActions cancel={cancel} save={() => void save()} label="Save attendance" busy={busy} disabled={needsReview || saveBlocked}
      feedback={hasFeedback ? <>
        {recovery.storageWarning && recovery.storageWarning !== saveError && <Copy tone="error">{recovery.storageWarning}</Copy>}
        {recovery.pending && !busy && <Copy small tone="muted">The last save may have gone through. Tap Save to check and retry.</Copy>}
        {saveError && <Copy tone="error">{saveError}</Copy>}
      </> : undefined} />}>
      <Title>{rows.some(row => row.saved) ? "Edit attendance" : "Mark attendance"}</Title>
      <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} disabled={busy} />
      <Copy tone="muted">{marked} of {rows.length} marked</Copy>
      {needsReview && <Notice>This draft was started before attendance revisions were available. Review the saved attendance before saving it.</Notice>}
      {(needsReview || saveBlocked) && <Button label="Review saved attendance" onPress={reviewSaved} />}
      <Button label="Mark all present" disabled={inputDisabled} onPress={() => {
        setDraft(Object.fromEntries(rows.map(row => [
          row.employeeId, { status: "present" as const, notes: markFor(row)?.notes ?? "", values: markFor(row)?.values ?? {} },
        ])));
        setSaveError("");
        setValidation(undefined);
      }} />
      <Card>
        {rows.map((row, index) => {
          const mark = markFor(row);
          return <View key={row.employeeId} style={{
            gap: 8, borderTopWidth: index === 0 ? 0 : 1, borderColor: color.line, paddingTop: index === 0 ? 0 : 12,
          }}>
            <View style={ui.between}>
              <Text style={[ui.label, { flex: 1, color: color.text }]}>{row.name}</Text>
              <Copy tone={mark ? "normal" : "muted"} small>{statusLabel(mark?.status)}</Copy>
            </View>
            {(row.designation || row.category) && <Copy tone="muted" small>{[row.designation, row.category].filter(Boolean).join(" · ")}</Copy>}
            <View style={ui.row}>
              {(["present", "absent"] as const).map(status => <Button key={status}
                label={statusLabel(status)} accessibilityLabel={statusLabel(status) + " · " + row.name}
                flex selected={mark?.status === status} disabled={inputDisabled}
                onPress={() => changeRow(row, { status, notes: mark?.notes ?? "", values: mark?.values ?? {} })} />)}
            </View>
            {validation === row.employeeId && !mark && <Copy tone="error">Choose Present or Absent.</Copy>}
            {mark && <>
              <View style={ui.stack}>
                <FieldLabel>Notes</FieldLabel>
                <TextInput testID={"attendance-notes-" + row.employeeId} accessibilityLabel={"Notes for " + row.name} editable={!inputDisabled} value={mark.notes}
                  onChangeText={notes => changeRow(row, { ...mark, notes })} multiline maxLength={2000}
                  placeholder="Add a note (optional)" placeholderTextColor={color.subtle}
                  style={[ui.input, { color: color.text, borderColor: color.line, textAlignVertical: "top" }]} />
              </View>
              {row.definition.fields.map(field => <FieldInput key={field.id} api={api} siteId={site.id}
                field={field} value={mark.values[field.id] ?? ""} disabled={inputDisabled}
                change={value => changeRow(row, { ...mark, values: { ...mark.values, [field.id]: value } })} />)}
            </>}
          </View>;
        })}
      </Card>
    </Page>;
  }

  const records: (RegisterRow & { employee?: Row })[] = [
    ...rows.map(row => ({ id: row.employeeId, title: row.name, employee: row, cells: {
      name: row.name, designation: row.designation, status: statusLabel(row.saved?.status),
    } })),
    ...(sheet?.configuredRecords ?? []).map(record => ({ id: record.id, title: record.name, cells: {
      name: record.name, designation: "", status: record.values.status ?? "Earlier entry",
    } })),
  ];
  return <Page>
    <RegisterHeader title={sheet?.label ?? "Daily Attendance"} metric="attendance" />
    <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} disabled={busy} />
    {!sheet && resource.loading && <Loading label="Loading attendance…" />}
    {!sheet && resource.error && <Failure message={resource.error} retry={resource.retry} />}
    {sheet && <>
      {sheet.notice && <Notice>{sheet.notice}</Notice>}
      {editing && <>
        {changed && <Notice>Attendance or its form changed for this date. Your draft is still on this device.</Notice>}
        {reviewing && needsReview && sheet.canEdit && !changed && !!sheet.revision &&
          <Button label="Use this reviewed attendance for the draft" onPress={adoptReviewedRevision} />}
        {reviewing && !needsReview && sheet.canEdit && !changed &&
          <Button label="Return to draft" onPress={() => { setReviewing(false); setSaveBlocked(false); setSaveError(""); }} />}
        <Button label="Keep draft and close" kind="text" onPress={() => { store.flush(); closeEditor(); }} />
      </>}
      {savedNotice && <View accessibilityLiveRegion="polite"><Copy>Attendance saved for {formatDay(day)}.</Copy></View>}
      <RegisterToolbar value={search} change={setSearch} placeholder="Search attendance…"
        action={!editing && sheet.canEdit && !!sheet.revision && rows.length > 0 && <Button kind="primary" icon={Plus} label={marked ? "Edit attendance" : "Mark attendance"}
          onPress={() => {
            setSavedNotice(false);
            setStarting({ key: randomUUID(), baseline: attendanceStamp(sheet), revision: sheet.revision });
            setEditing(true);
          }} />} />
      {!!rows.length && <Copy tone="muted" small>
        {rows.filter(row => row.saved?.status === "present").length} present
        {" · "}{rows.filter(row => row.saved?.status === "absent").length} absent
        {sheet.canEdit ? " · " + (rows.length - marked) + " not marked" : ""}
      </Copy>}
      <RegisterTable key={search} columns={columns} rows={records.filter(row => matchesRegister(row, search))}
        empty={search.trim() ? "No matching records." : sheet.notice ? "No saved attendance for this date." : "No employees to mark for this date."}
        onOpen={record => record.employee ? setDetail(record.employee) : openConfigured(record.id)} />
      {sheet.configured && <Button label="Open configured attendance" onPress={() => openConfigured()} />}
    </>}
    <WorkspaceFootnote />
    {detail && <Sheet title={detail.name} close={() => setDetail(undefined)}>
      <Copy tone="muted">{[detail.designation, detail.category].filter(Boolean).join(" · ")}</Copy>
      <Copy>{formatDay(day)} · {statusLabel(detail.saved?.status)}</Copy>
      {!!detail.saved?.notes && <Copy>{detail.saved.notes}</Copy>}
      {detail.saved && detail.definition.fields.map(field => <Copy key={field.id}>
        {field.name}{field.unit ? " (" + field.unit + ")" : ""} · {displayField(field, detail.saved!.values[field.id])}
      </Copy>)}
      {sheet?.configured && detail.recordId && <Button label="View earlier mark" onPress={() => {
        setDetail(undefined);
        openConfigured(detail.recordId);
      }} />}
    </Sheet>}
  </Page>;
}
