import { useEffect, useRef, useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";
import { Plus } from "lucide-react-native";
import type { AttendanceDay, AttendanceInput, AttendanceStatus, Mark, RegisterColumn, RegisterRow, Site } from "../shared/contracts";
import { errorMessage, MobileApi, RequestError, useResource } from "./client";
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

export function Attendance({ api, site, today, day, selectDay, onGuard, openConfigured }: {
  api: MobileApi; site: Site; today: string; day: string; selectDay: (day: string) => void;
  onGuard: (dirty: boolean, busy: boolean) => void;
  openConfigured: (id?: string) => void;
}) {
  const color = useTheme();
  const path = api.sitePath(site.id, "attendance", day);
  const resource = useResource<AttendanceDay>(api, path);
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<Row>();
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

  const cancel = () => dirty ? Alert.alert("Discard changes?", "Your unsaved attendance marks will be cleared.", [
    { text: "Keep editing", style: "cancel" }, { text: "Discard", style: "destructive", onPress: closeEditor },
  ]) : closeEditor();

  if (editing && sheet?.canEdit) {
    return <Page footer={<FormActions cancel={cancel} save={() => void save()} label="Save attendance" busy={busy}
      feedback={saveError ? <Copy tone="error">{saveError}</Copy> : undefined} />}>
      <Title>{rows.some(row => row.saved) ? "Edit attendance" : "Mark attendance"}</Title>
      <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} disabled={busy} />
      <Copy tone="muted">{marked} of {rows.length} marked</Copy>
      {needsReload && <Button label="Reload roster" onPress={() => {
        setSavedResult(undefined);
        setNeedsReload(false);
        resource.retry();
      }} />}
      <Button label="Mark all present" disabled={busy} onPress={() => {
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
                flex selected={mark?.status === status} disabled={busy}
                onPress={() => changeRow(row, { status, notes: mark?.notes ?? "", values: mark?.values ?? {} })} />)}
            </View>
            {validation === row.employeeId && !mark && <Copy tone="error">Choose Present or Absent.</Copy>}
            {mark && <>
              <View style={ui.stack}>
                <FieldLabel>Notes</FieldLabel>
                <TextInput testID={"attendance-notes-" + row.employeeId} accessibilityLabel={"Notes for " + row.name} editable={!busy} value={mark.notes}
                  onChangeText={notes => changeRow(row, { ...mark, notes })} multiline maxLength={2000}
                  placeholder="Add a note (optional)" placeholderTextColor={color.subtle}
                  style={[ui.input, { color: color.text, borderColor: color.line, textAlignVertical: "top" }]} />
              </View>
              {row.definition.fields.map(field => <FieldInput key={field.id} api={api} siteId={site.id}
                field={field} value={mark.values[field.id] ?? ""} disabled={busy}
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
      {editing && <Button label="Close editor" onPress={cancel} />}
      {savedNotice && <View accessibilityLiveRegion="polite"><Copy>Attendance saved for {formatDay(day)}.</Copy></View>}
      <RegisterToolbar value={search} change={setSearch} placeholder="Search attendance…"
        action={sheet.canEdit && rows.length > 0 && <Button kind="primary" icon={Plus} label={marked ? "Edit attendance" : "Mark attendance"}
          onPress={() => { setSavedNotice(false); setEditing(true); }} />} />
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
