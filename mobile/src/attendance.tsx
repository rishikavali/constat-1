import { useEffect, useRef, useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";
import type { AttendanceDay, AttendanceInput, AttendanceStatus, Mark, Site } from "../shared/contracts";
import { errorMessage, MobileApi, RequestError, useResource } from "./client";
import { DateBar, formatDay } from "./dates";
import { displayField, FieldInput } from "./fields";
import { Button, Card, Copy, Failure, Loading, Page, Sheet, Title, ui, useTheme } from "./ui";

type Row = AttendanceDay["rows"][number];

function statusLabel(mark: AttendanceStatus | undefined) {
  return mark === "present" ? "Present" : mark === "absent" ? "Absent" : "Not marked";
}

export function Attendance({ api, site, today, day, selectDay, onGuard, openConfigured }: {
  api: MobileApi; site: Site; today: string; day: string; selectDay: (day: string) => void;
  onGuard: (dirty: boolean, busy: boolean) => void;
  openConfigured: (id?: string) => void;
}) {
  const color = useTheme();
  const path = api.sitePath(site.id, "attendance", day);
  const resource = useResource<AttendanceDay>(api, path);
  const [savedResult, setSavedResult] = useState<AttendanceDay>();
  const [draft, setDraft] = useState<Record<string, Mark>>({});
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [needsReload, setNeedsReload] = useState(false);
  const [validation, setValidation] = useState<string>();
  const submitting = useRef(false);
  const sheet = savedResult ?? resource.data;
  const dirty = Object.keys(draft).length > 0;
  useEffect(() => {
    onGuard(dirty, busy);
    return () => onGuard(false, false);
  }, [dirty, busy, onGuard]);

  const markFor = (row: Row) => editing && sheet?.canEdit ? draft[row.employeeId] ?? row.saved : row.saved;
  const rows = sheet?.rows ?? [];
  const marked = rows.filter(row => markFor(row)).length;

  function changeRow(row: Row, mark: Mark) {
    setDraft(current => ({ ...current, [row.employeeId]: mark }));
    setValidation(undefined);
    setSaveError("");
  }

  function closeEditor() {
    setEditing(false);
    setDraft({});
    setSaveError("");
    setNeedsReload(false);
    setValidation(undefined);
  }

  async function save() {
    if (submitting.current || !sheet?.canEdit) return;
    const entries: AttendanceInput[] = [];
    for (const row of sheet.rows) {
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
    onGuard(dirty, true);
    setBusy(true);
    setSaveError("");
    setNeedsReload(false);
    try {
      const result = await api.request<AttendanceDay>(path, { method: "PUT", body: { entries } });
      setSavedResult(result);
      setDraft({});
      setEditing(false);
      setSavedNotice(true);
    } catch (error) {
      setSaveError(errorMessage(error));
      setNeedsReload(error instanceof RequestError && (error.status === 409 || error.status === 403));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const footer = editing && sheet?.canEdit ? <View style={{
    padding: 14, borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.surface, gap: 6,
  }}>
    <View accessibilityLiveRegion="polite">
      {saveError ? <Copy tone="error">{saveError}</Copy> : <Copy tone="muted" small>{marked} of {rows.length} marked</Copy>}
    </View>
    {needsReload && <Button label="Reload roster" onPress={() => {
      setSavedResult(undefined);
      setNeedsReload(false);
      resource.retry();
    }} />}
    <View style={ui.row}>
      <Button label="Cancel" disabled={busy} onPress={() => dirty ? Alert.alert("Discard changes?", "Your unsaved attendance marks will be cleared.", [
        { text: "Keep editing", style: "cancel" }, { text: "Discard", style: "destructive", onPress: closeEditor },
      ]) : closeEditor()} />
      <Button label={busy ? "Saving…" : "Save attendance"} onPress={() => void save()} kind="primary" flex disabled={busy} />
    </View>
  </View> : undefined;

  return <Page footer={footer}>
    <Title>{sheet?.label ?? "Daily Attendance"}</Title>
    <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} disabled={busy} />
    {!sheet && resource.loading && <Loading label="Loading attendance…" />}
    {!sheet && resource.error && <Failure message={resource.error} retry={resource.retry} />}
    {sheet && <>
      {sheet.notice && <Card><Copy tone="muted">{sheet.notice}</Copy>
        {editing && <Button label="Close editor" onPress={closeEditor} />}</Card>}
      {savedNotice && !editing && <View accessibilityLiveRegion="polite"><Copy>Attendance saved for {formatDay(day)}.</Copy></View>}
      {!sheet.rows.length && !sheet.configuredRecords.length && <Card>
        <Copy tone="muted">{sheet.notice ? "No saved attendance for this date." : "No employees to mark for this date."}</Copy>
      </Card>}
      {!!sheet.rows.length && <Card>
        <Title small>{editing ? "Mark attendance" : "Attendance record"}</Title>
        <Copy tone="muted" small>{rows.filter(row => markFor(row)?.status === "present").length} present
          {" · "}{rows.filter(row => markFor(row)?.status === "absent").length} absent
          {sheet.canEdit ? " · " + (rows.length - marked) + " not marked" : ""}</Copy>
        {sheet.canEdit && (editing ? <Button label="Mark all present" disabled={busy} onPress={() => {
          setDraft(Object.fromEntries(rows.map(row => [
            row.employeeId, { status: "present" as const, notes: markFor(row)?.notes ?? "", values: markFor(row)?.values ?? {} },
          ])));
          setSaveError("");
          setValidation(undefined);
        }} /> : <Button kind="primary" label={marked ? "Edit attendance" : "Mark attendance"} onPress={() => {
          setSavedNotice(false);
          setEditing(true);
        }} />)}
      </Card>}
      {rows.map(row => {
        const mark = markFor(row);
        const isEditable = editing && sheet.canEdit;
        const detail = [row.designation, row.category].filter(Boolean).join(" · ");
        return <Card key={row.employeeId}>
          <View style={ui.between}>
            <Text style={[ui.label, { flex: 1, color: color.text }]}>{row.name}</Text>
            <Copy tone={mark ? "normal" : "muted"} small>{statusLabel(mark?.status)}</Copy>
          </View>
          {!!detail && <Copy tone="muted" small>{detail}</Copy>}
          {isEditable ? <>
            <View style={ui.row}>
              {(["present", "absent"] as const).map(status => <Button key={status}
                label={statusLabel(status)} accessibilityLabel={statusLabel(status) + " · " + row.name}
                flex selected={mark?.status === status} disabled={busy}
                onPress={() => changeRow(row, { status, notes: mark?.notes ?? "", values: mark?.values ?? {} })} />)}
            </View>
            {validation === row.employeeId && !mark && <Copy tone="error">Choose Present or Absent.</Copy>}
            {mark && <>
              <TextInput accessibilityLabel={"Notes for " + row.name} editable={!busy} value={mark.notes}
                onChangeText={notes => changeRow(row, { ...mark, notes })} multiline maxLength={2000}
                placeholder="Add a note (optional)" placeholderTextColor={color.muted}
                style={[ui.input, { color: color.text, borderColor: color.line, textAlignVertical: "top" }]} />
              {row.definition.fields.map(field => <FieldInput key={field.id} api={api} siteId={site.id}
                field={field} value={mark.values[field.id] ?? ""} disabled={busy}
                change={value => changeRow(row, { ...mark, values: { ...mark.values, [field.id]: value } })} />)}
            </>}
          </> : <>
            {!!row.saved?.notes && <Copy>{row.saved.notes}</Copy>}
            {row.saved && row.definition.fields.map(field => <Copy key={field.id} tone="muted" small>
              {field.name}{field.unit ? " (" + field.unit + ")" : ""} · {displayField(field, row.saved!.values[field.id])}
            </Copy>)}
            {sheet.configured && row.recordId && <Button label="View earlier mark" onPress={() => openConfigured(row.recordId)} />}
          </>}
        </Card>;
      })}
      {sheet.configuredRecords.map(record => <Card key={record.id}>
        <Title small>{record.name}</Title>
        {record.definition.fields.map(field => <Copy key={field.id}>
          {field.name}{field.unit ? " (" + field.unit + ")" : ""} · {displayField(field, record.values[field.id])}
        </Copy>)}
        <Button label="View configured entry" onPress={() => openConfigured(record.id)} />
      </Card>)}
      {sheet.configured && <Button label="Open configured attendance" onPress={() => openConfigured()} />}
    </>}
  </Page>;
}
