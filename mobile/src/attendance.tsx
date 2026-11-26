import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Keyboard, Text, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { Check, ChevronDown, ChevronRight, Plus, X } from "lucide-react-native";
import type { AttendanceDay, AttendanceInput, AttendanceSave, AttendanceStatus, Mark, RegisterRow, Site } from "../shared/contracts";
import { errorMessage, MobileApi, RequestError, useResource } from "./client";
import { useLocalDraft, type FormGuard } from "./draft";
import { attendanceStamp, type AttendanceDraft } from "./draft-model";
import { recoverAttendance } from "./draft-recovery";
import type { DraftStorage } from "./draft-storage";
import { DateBar, formatDay } from "./dates";
import { EntryControl, EntryPage } from "./entry-form";
import { displayField, FieldInput } from "./fields";
import { BackButton } from "./navigation";
import { DetailLine, matchesRegister, RegisterHeader, RegisterLedger, RegisterSearch } from "./register";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { Button, Copy, Failure, FieldLabel, FormActions, Group, Loading, Notice, Page, ScreenLayer, Sheet, Title, ui, useTheme } from "./ui";

type Row = AttendanceDay["rows"][number];
const fieldKey = (row: Row, field: string) => row.employeeId + ":" + field;

function statusLabel(mark: AttendanceStatus | undefined) {
  return mark === "present" ? "Present" : mark === "absent" ? "Absent" : "Not marked";
}

export function Attendance({ api, site, today, day, selectDay, onGuard, openConfigured, store, restored,
  recoveredSave, onEditing, registerBack, onSavedDay, startRecording }: {
  api: MobileApi; site: Site; today: string; day: string; selectDay: (day: string) => void;
  onGuard: FormGuard; store: DraftStorage; restored?: AttendanceDraft; recoveredSave?: boolean;
  openConfigured: (id?: string, create?: boolean) => void;
  startRecording?: boolean;
  onEditing: (editing: boolean) => void; registerBack: (action: (() => void) | null) => void; onSavedDay: () => void;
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
  const [validation, setValidation] = useState<{ field: string; message: string }>();
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({});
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
  const showingEditor = !!(editing && sheet?.canEdit && !changed && !reviewing);
  useEffect(() => { onGuard(hasDraft, busy, recovery.discard); }, [hasDraft, busy, onGuard, recovery.discard]);
  useEffect(() => () => onGuard(false, false), [onGuard]);

  const markFor = (row: Row) => editing && sheet?.canEdit ? draft[row.employeeId] ?? row.saved : row.saved;
  const rows = sheet?.rows ?? [];
  const marked = rows.filter(row => markFor(row)).length;
  const began = useRef(false);
  const begin = useCallback((saved: AttendanceDay) => {
    setSavedNotice(false);
    setStarting({ key: randomUUID(), baseline: attendanceStamp(saved), revision: saved.revision });
    setEditing(true);
  }, []);
  useEffect(() => {
    if (!startRecording || !sheet || began.current) return;
    const frame = requestAnimationFrame(() => {
      began.current = true;
      if (sheet.configured) openConfigured(undefined, true);
      else if (sheet.canEdit && sheet.revision) begin(sheet);
    });
    return () => cancelAnimationFrame(frame);
  }, [begin, openConfigured, sheet, startRecording]);

  function changeRow(row: Row, mark: Mark) {
    setDraft(current => ({ ...current, [row.employeeId]: mark }));
    setValidation(undefined);
    setSaveError("");
  }

  function closeEditor() {
    Keyboard.dismiss();
    recovery.reset();
    setStarting(undefined);
    setEditing(false);
    setDraft({});
    setSaveError("");
    setSaveBlocked(false);
    setReviewing(false);
    setValidation(undefined);
    setOpenNotes({});
  }

  async function save() {
    if (submitting.current || !sheet?.canEdit || !snapshot?.revision || changed || saveBlocked || reviewing) return;
    const revision = snapshot.revision;
    const entries: AttendanceInput[] = recovery.pending ?? [];
    if (!recovery.pending) for (const row of sheet.rows) {
      const mark = markFor(row);
      if (!mark) {
        setValidation({ field: fieldKey(row, "mark"), message: "Choose Present or Absent." });
        return;
      }
      const missing = row.saved === null && row.definition.fields.find(field => field.required && !mark.values[field.id]?.trim());
      if (missing) {
        setValidation({ field: fieldKey(row, missing.id), message: missing.name + " is required." });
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
      onSavedDay();
    } catch (error) {
      const blocked = error instanceof RequestError && (error.status === 409 || error.status === 403);
      setSaveBlocked(blocked);
      setSaveError(errorMessage(error) + (blocked && hasDraft ? " Your draft is still on this device." : ""));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const cancel = () => {
    if (submitting.current) return;
    if (!hasDraft) { closeEditor(); return; }
    Alert.alert("Discard changes?", "Your unsaved attendance marks will be cleared.", [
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
    ]);
  };
  useEffect(() => {
    onEditing(showingEditor);
    return () => onEditing(false);
  }, [onEditing, showingEditor]);
  useEffect(() => {
    registerBack(showingEditor ? cancel : null);
    return () => registerBack(null);
  });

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
  const editor = showingEditor && <EntryPage error={validation}
    fields={rows.flatMap(row => markFor(row) ? row.definition.fields.map(field => ({ ...field, id: fieldKey(row, field.id) })) : [])}
    footer={<FormActions cancel={cancel} save={() => void save()} label="Save attendance" busy={busy} disabled={needsReview || saveBlocked}
      draftSaved={dirty && !recovery.pending && !busy ? recovery.savedLocally : undefined}
      feedback={hasFeedback ? <>
        {recovery.storageWarning && recovery.storageWarning !== saveError && <Copy tone="error">{recovery.storageWarning}</Copy>}
        {recovery.pending && !busy && <Copy small tone="muted">The last save may have gone through. Tap Save to check and retry.</Copy>}
        {saveError && <Copy tone="error">{saveError}</Copy>}
      </> : undefined} />}>
      <View style={[ui.row, { marginLeft: -8, gap: 2 }]}>
        <BackButton back={cancel} />
        <View style={ui.fill}>
          <Title icon={trackingRegisterIcon("attendance")}>{rows.some(row => row.saved) ? "Edit attendance" : "Mark attendance"}</Title>
        </View>
      </View>
      <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} disabled={busy} />
      {needsReview && <Notice>This draft was started before attendance revisions were available. Review the saved attendance before saving it.</Notice>}
      {(needsReview || saveBlocked) && <Button label="Review saved attendance" onPress={reviewSaved} />}
      <View style={[ui.wrap, { justifyContent: "space-between" }]}>
        <Copy tone="muted" small>{marked} of {rows.length} marked</Copy>
        <Button label="Mark all present" disabled={inputDisabled} onPress={() => {
          setDraft(Object.fromEntries(rows.map(row => [
            row.employeeId, { status: "present" as const, notes: markFor(row)?.notes ?? "", values: markFor(row)?.values ?? {} },
          ])));
          setSaveError("");
          setValidation(undefined);
        }} />
      </View>
      <Group style={{ paddingHorizontal: 11 }}>
        {rows.map((row, index) => {
          const mark = markFor(row);
          const noteOpen = openNotes[row.employeeId] ?? !!restored?.marks[row.employeeId]?.notes;
          const statusError = validation?.field === fieldKey(row, "mark") ? validation.message : undefined;
          return <View key={row.employeeId} style={{
            gap: 6, borderTopWidth: index === 0 ? 1 : 0, borderBottomWidth: 1, borderColor: color.line, paddingVertical: 10,
          }}>
            <EntryControl id={fieldKey(row, "mark")}>{({ attachAnchor, attachControl }) => <View ref={attachAnchor} collapsable={false} style={ui.stack}>
              <View style={[ui.wrap, { justifyContent: "space-between", alignItems: "flex-start", gap: 6 }]}>
                <View style={{ minWidth: 95, flex: 1, gap: 1 }}>
                  <Text style={[ui.copy, font.semibold, { color: color.text }]}>{row.name}</Text>
                  {(row.designation || row.category) && <Copy tone="muted" small>{row.designation || row.category}</Copy>}
                </View>
                <View style={[ui.wrap, { gap: 5 }]}>
                  {(["present", "absent"] as const).map(status => <Button key={status} compact
                    label={statusLabel(status)} accessibilityLabel={statusLabel(status) + " · " + row.name} attendance={status}
                    ref={status === "present" ? attachControl : undefined} invalid={!!statusError}
                    icon={mark?.status === status ? status === "present" ? Check : X : undefined}
                    selected={mark?.status === status} disabled={inputDisabled}
                    onPress={() => changeRow(row, { status, notes: mark?.notes ?? "", values: mark?.values ?? {} })} />)}
                </View>
              </View>
              {statusError && <Copy tone="error" small>{statusError}</Copy>}
            </View>}</EntryControl>
            {mark && <>
              <View style={{ alignSelf: "flex-start" }}>
                <Button testID={"attendance-toggle-note-" + row.employeeId} kind="text" leading subdued
                  label={noteOpen ? "Hide note" : mark.notes ? "Show note" : "Add note"} trailingIcon={noteOpen ? ChevronDown : ChevronRight}
                  onPress={() => setOpenNotes(current => ({ ...current, [row.employeeId]: !noteOpen }))} disabled={busy} />
              </View>
              {noteOpen && <EntryControl id={fieldKey(row, "notes")}>{({ attachAnchor, attachControl, onFocus, onBlur }) => <View ref={attachAnchor}
                collapsable={false} style={ui.stack}>
                <FieldLabel>Notes</FieldLabel>
                <TextInput ref={attachControl} onFocus={onFocus} onBlur={onBlur} testID={"attendance-notes-" + row.employeeId}
                  accessibilityLabel={"Notes for " + row.name} editable={!inputDisabled} value={mark.notes}
                  onChangeText={notes => changeRow(row, { ...mark, notes })} multiline maxLength={2000}
                  placeholder="Add a note (optional)" placeholderTextColor={color.subtle}
                  keyboardAppearance={color.mode === "dark" ? "dark" : "light"}
                  style={[ui.input, { minHeight: 68, color: color.text, borderColor: color.frame, textAlignVertical: "top" }]} />
              </View>}</EntryControl>}
              {row.definition.fields.map(field => <FieldInput key={field.id} api={api} siteId={site.id}
                field={field} navigationId={fieldKey(row, field.id)}
                error={validation?.field === fieldKey(row, field.id) ? validation.message : undefined}
                value={mark.values[field.id] ?? ""} disabled={inputDisabled}
                change={value => changeRow(row, { ...mark, values: { ...mark.values, [field.id]: value } })} />)}
            </>}
          </View>;
        })}
      </Group>
    </EntryPage>;

  const records: (RegisterRow & { employee?: Row })[] = [
    ...rows.map(row => ({ id: row.employeeId, title: row.name, employee: row, cells: {
      name: row.name, designation: row.designation, status: statusLabel(row.saved?.status),
    } })),
    ...(sheet?.configuredRecords ?? []).map(record => ({ id: record.id, title: record.name, cells: {
      name: record.name, designation: "", status: record.values.status ?? "Earlier entry",
    } })),
  ];
  return <View style={ui.fill}>
    <ScreenLayer hidden={showingEditor}>
    <Page search={sheet && <RegisterSearch value={search} change={setSearch} placeholder="Search attendance…" />}>
    <RegisterHeader title={sheet?.label ?? "Daily Attendance"} metric="attendance"
      control={!editing && sheet?.canEdit && !!sheet.revision && rows.length > 0 &&
        <Button kind="primary" icon={Plus} label={marked ? "Edit attendance" : "Mark attendance"}
          onPress={() => begin(sheet)} />} />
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
      {!!rows.length && <Copy tone="muted" small>
        {rows.filter(row => row.saved?.status === "present").length} present
        {" · "}{rows.filter(row => row.saved?.status === "absent").length} absent
        {sheet.canEdit ? " · " + (rows.length - marked) + " not marked" : ""}
      </Copy>}
      <RegisterLedger key={search} heading="Employee" valueHeading="Attendance" rows={records.filter(row => matchesRegister(row, search))}
        summary={row => ({ title: row.title, supporting: row.cells.designation, value: row.cells.status, status: true })}
        countLabel="employee"
        empty={search.trim() ? "No matching records." : sheet.notice ? "No saved attendance for this date." : "No employees to mark for this date."}
        onOpen={record => record.employee ? setDetail(record.employee) : openConfigured(record.id)} />
      {sheet.configured && <Button label="Open configured attendance" icon={trackingRegisterIcon("attendance")} onPress={() => openConfigured()} />}
    </>}
    </Page>
    {detail && <Sheet title={detail.name} closeID="record-detail-close" close={() => setDetail(undefined)}>
      <DetailLine label="Designation" value={detail.designation} />
      {detail.category && <DetailLine label="Category" value={detail.category} />}
      <DetailLine label="Date" value={formatDay(day)} />
      <DetailLine label="Attendance" value={statusLabel(detail.saved?.status)} />
      {!!detail.saved?.notes && <DetailLine label="Notes" value={detail.saved.notes} wide />}
      {detail.saved && detail.definition.fields.map(field => <DetailLine key={field.id}
        label={field.name + (field.unit ? " (" + field.unit + ")" : "")} value={displayField(field, detail.saved!.values[field.id])} />)}
      {sheet?.configured && detail.recordId && <Button label="View earlier mark" onPress={() => {
        setDetail(undefined);
        openConfigured(detail.recordId);
      }} />}
    </Sheet>}
    </ScreenLayer>
    {editor}
  </View>;
}
