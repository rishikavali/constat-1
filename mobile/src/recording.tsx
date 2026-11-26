import { useMemo, useRef, useState } from "react";
import { Keyboard, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { Minus, Plus } from "lucide-react-native";
import type { AttachmentDraft, EntryForm, EntryLink, EntrySave, MaterialMovement, RecordRow, RecordsDay, Site } from "../shared/contracts";
import { errorMessage, MobileApi, useResource } from "./client";
import { DateBar, EntryDate, formatDay } from "./dates";
import { useDraftSave, useLocalDraft, type FormGuard } from "./draft";
import type { EntryDraft } from "./draft-model";
import { checkEntryDraft, draftEntryPath, entryTemplate, recoverEntry, type SaveResult } from "./draft-recovery";
import type { DraftStorage } from "./draft-storage";
import { EntryPage, SavedFeedback } from "./entry-form";
import { FieldInput, displayField, OptionSheet } from "./fields";
import { AttachmentEditor, pickAttachment, SavedAttachments, type AttachmentSource } from "./recording-media";
import { DetailLine, matchesRegister, RegisterHeader, RegisterLedger, RegisterToolbar } from "./register";
import { Button, Copy, Failure, FormActions, Loading, Notice, Page, ScreenLayer, Sheet, Title, ui } from "./ui";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
type Context = { api: MobileApi; site: Site; today: string; day: string };
export type RecordingEntry = EntryLink & { draft?: EntryDraft };
type Props = Context & {
  metric: string; label?: string; entry?: RecordingEntry; chooseWorkItem?: boolean; refresh?: number;
  selectDay: (day: string) => void; open: (entry: RecordingEntry) => void;
  onSaved: (id: string, date: string, metric: string, another: boolean) => void;
  store: DraftStorage; onGuard: FormGuard; back: () => void;
};
function path(api: MobileApi, site: Site, resource: string, metric: string, day: string, id?: string) {
  return api.sitePath(site.id, "records" + resource, day) + "&metric=" + encodeURIComponent(metric) +
    (id ? "&id=" + encodeURIComponent(id) : "");
}

export function Recording(props: Props) {
  const [search, setSearch] = useState("");
  const entry = props.entry;
  return <View style={ui.fill}>
    <ScreenLayer hidden={!!entry?.editing}>
      <Register {...props} search={search} setSearch={setSearch} />
    </ScreenLayer>
    {entry && <Entry key={entry.metric + ":" + (entry.draft?.key ?? entry.id ?? entry.afterSave) + ":" + entry.editing}
      {...props} entry={entry} />}
  </View>;
}

function ledgerSummary(data: RecordsDay, metric: string, row: RecordRow) {
  const cells = row.cells;
  const firstValue = data.columns.find(column => column.numeric);
  const primary = data.columns.find(column => column.primary);
  const base = { title: row.title, supporting: row.detail || cells.date, value: row.value ?? (firstValue && cells[firstValue.key]) };
  if (data.materialMovements) return { ...base, supporting: [row.detail, cells.date].filter(Boolean).join(" · "),
    value: cells.type === "Received" && row.value ? "+" + row.value : row.value };
  switch (metric) {
    case "accounts": return { ...base, supporting: [cells.date, cells.bill && "Bill attached"].filter(Boolean).join(" · ") };
    case "issues": return { ...base, supporting: [cells.assignedTo, cells.due && "Due " + cells.due].filter(Boolean).join(" · "),
      value: cells.status, status: true };
    case "stores": return { ...base, status: true };
    case "attendance": return { ...base, supporting: cells.notes || cells.date, status: true };
    case "daily-work-notes": return { ...base, title: row.detail || row.title, supporting: cells.date, value: cells.photos };
    case "work-log": return { ...base, supporting: [row.detail, cells.date].filter(Boolean).join(" · ") };
    default: return { ...base, title: (primary && cells[primary.key]) || row.title };
  }
}

function Register({ api, site, today, day, metric, label, chooseWorkItem, refresh, selectDay, open, search, setSearch }: Props & {
  search: string; setSearch: (value: string) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [dismissed, setDismissed] = useState<number>();
  const chooseAnother = !!chooseWorkItem && dismissed !== refresh;
  const result = useResource<RecordsDay>(api, path(api, site, "", metric, day), refresh);
  const data = result.data;
  const create = (target: string, movement?: MaterialMovement) => {
    setChoosing(false);
    open({ metric: target, editing: true, movement });
  };
  const action = data?.workItems ? "Record" : metric === "issues" ? "Report"
    : metric === "stores" ? "Record usage" : metric === "accounts" ? "Add"
      : metric === "daily-work-notes" ? "Add note" : "Add entry";
  const placeholder = metric === "accounts" ? "Search expenses" : metric === "issues" ? "Search issues"
    : metric === "stores" ? "Search items" : metric === "work-log" ? "Search work items" : "Search entries";
  return <Page>
    <RegisterHeader title={data?.label ?? label ?? "Records"} description={metric.startsWith("custom:") ? data?.description : undefined} />
    <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} />
    {result.loading && <Loading label="Loading records…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {data && <>
      {data.notice && <Notice>{data.notice}</Notice>}
      <RegisterToolbar value={search} change={setSearch} placeholder={placeholder}
        action={data.canAdd && !data.materialMovements && <Button testID="register-add" label={action} icon={Plus}
          kind="primary" onPress={() => data.workItems ? setChoosing(true) : create(metric)} />} />
      {data.canAdd && data.materialMovements && <View style={ui.row}>
        <Button testID="register-add" label="Received" icon={Plus} kind="primary" flex onPress={() => create(metric, "Received")} />
        <Button testID="register-consume" label="Consumed" icon={Minus} flex onPress={() => create(metric, "Consumed")} />
      </View>}
      <RegisterLedger key={day + ":" + search} rows={data.records.filter(record => matchesRegister(record, search))}
        heading={data.materialMovements ? "Movement" : metric === "accounts" ? "Expense" : data.columns.find(column => column.primary)?.label}
        valueHeading={data.materialMovements || metric === "work-log" ? "Quantity" : metric === "accounts" ? "Amount"
          : metric === "stores" ? day === today ? "Use today" : "Usage" : metric === "daily-work-notes" ? "Photos"
            : data.columns.find(column => column.status || column.numeric)?.label}
        summary={row => ledgerSummary(data, metric, row)} empty={search.trim() ? "No matching records." : undefined}
        onOpen={record => open({ id: record.id, metric: record.metric, editing: false })} />
      {(choosing || chooseAnother) && data.workItems && <OptionSheet name="Choose work item" options={data.workItems} selected=""
        select={create} close={() => { setChoosing(false); setDismissed(refresh); }}>{chooseAnother && <SavedFeedback />}</OptionSheet>}
    </>}
  </Page>;
}

function Entry(props: Props & { entry: RecordingEntry }) {
  const { api, site, day, entry, open, back } = props;
  const formDay = entry.draft?.revision ? entry.draft.baseDate : day;
  const result = useResource<EntryForm>(api, path(api, site, "/entry", entry.metric, formDay, entry.id), 0, { fresh: entry.editing });
  const message = result.loading ? <Loading label="Opening entry…" />
    : result.error ? <Failure message={result.error} retry={result.retry} /> : null;
  if (message) return entry.editing ? <Page>{entry.afterSave && <SavedFeedback />}{message}</Page>
    : <Sheet title="Entry details" close={back} closeID="record-detail-close">{message}</Sheet>;
  const form = result.data;
  if (!form) return null;
  if (entry.draft) {
    try { checkEntryDraft(entry.draft, form); }
    catch (error) { return <Page><Notice>{errorMessage(error)}</Notice></Page>; }
  }
  if (entry.editing && form.canEdit) return <Editor {...props} form={form} />;
  const titleField = { accounts: "description", issues: "title", stores: "storeItemId", attendance: "employeeId" }[entry.metric];
  const title = form.details.find(item => item.field.id === titleField);
  const detail = <>
    {entry.saved && <SavedFeedback />}
    <DetailLine label="Date" value={formatDay(form.date)} />
    {form.details.map(({ field, value }) => <DetailLine key={field.id} wide={field.multiline} testID={"entry-detail-" + field.id}
      label={field.name + (field.unit && !field.name.includes("(" + field.unit + ")") ? " (" + field.unit + ")" : "")}
      value={displayField(field, value)} />)}
    {form.individualValue && <>
      <DetailLine label={"Rate / " + form.individualValue.unit} value={money.format(form.individualValue.rate)} />
      <DetailLine label="Entry value" value={money.format(form.individualValue.value)} />
    </>}
    <SavedAttachments api={api} attachments={form.attachments} basePath={path(api, site, "/media", entry.metric, form.date, entry.id)} />
    {form.notice && <Copy tone="muted">{form.notice}</Copy>}
  </>;
  if (entry.editing) return <Page><Title>{form.label}</Title>{detail}</Page>;
  return <Sheet title={title ? displayField(title.field, title.value) : form.label} close={back} closeID="record-detail-close"
    footer={form.canEdit && <Button testID="record-edit" label="Edit entry" kind="primary"
      onPress={() => open({ ...entry, editing: true, saved: false })} />}>{detail}</Sheet>;
}

function Editor({ api, site, today, metric, form, entry, onGuard, onSaved, back, store }: Props & { form: EntryForm; entry: RecordingEntry }) {
  const [key] = useState(() => entry.draft?.key ?? randomUUID());
  const [date, setDate] = useState(entry.draft?.date ?? form.date);
  const [values, setValues] = useState(() => {
    if (entry.draft) return entry.draft.values;
    const movement = !entry.id && form.definition.fields.find(field => field.id === "type")?.options?.some(option => option.id === entry.movement);
    return movement ? { ...form.values, type: entry.movement! } : form.values;
  });
  const [attachments, setAttachments] = useState<AttachmentDraft[]>(entry.draft?.attachments ?? form.attachments);
  const [preparing, setPreparing] = useState(false);
  const preparingNow = useRef(false);
  const dirty = date !== form.date || Object.entries(values).some(([id, value]) => value !== form.values[id]) ||
    attachments.length !== form.attachments.length || attachments.some((item, index) =>
      item.base64 || item.id !== form.attachments[index]?.id || item.caption !== form.attachments[index]?.caption);
  const snapshot = useMemo<EntryDraft>(() => ({
    kind: "records", key, siteId: site.id, metric: entry.metric, register: metric, label: form.label,
    date, baseDate: entry.draft?.baseDate ?? form.date, id: entry.draft?.id ?? form.id,
    revision: form.revision, version: form.definition.version, template: entryTemplate(form),
    values, attachments: form.attachmentMode ? attachments : undefined, submitted: entry.draft?.submitted,
  }), [attachments, date, entry.draft, entry.metric, form, key, metric, site.id, values]);
  const recovery = useLocalDraft(store, snapshot, dirty);
  const guarded = dirty || !!recovery.pending;
  const submission = useDraftSave(guarded, onGuard, preparing, recovery.discard);
  const { saving, error, setError } = submission;
  const disabled = saving || preparing || !!recovery.pending;

  async function attach(source: AttachmentSource) {
    if (preparingNow.current || disabled) return;
    preparingNow.current = true;
    onGuard(guarded, true, recovery.discard);
    setPreparing(true);
    setError(undefined);
    try {
      const selected = await pickAttachment(source, form.attachmentMode === "bill");
      if (selected) setAttachments(current => form.attachmentMode === "bill" ? [selected] : [...current, selected]);
    } catch (cause) { setError({ message: errorMessage(cause), field: "attachments" }); }
    finally { setPreparing(false); preparingNow.current = false; }
  }

  const material = form.definition.fields.some(field => field.id === "type" &&
    field.options?.some(option => option.id === "Received") && field.options.some(option => option.id === "Consumed"));
  const repeatable = !entry.id && (material || metric === "accounts" || metric === "work-log");

  function save(another: boolean) {
    if (preparingNow.current) return;
    void submission.save(async () => {
      const body: EntrySave = { id: snapshot.id, revision: snapshot.revision, version: snapshot.version, values,
        ...(form.attachmentMode ? { attachments } : {}) };
      const result = await recovery.commit({ ...snapshot, submitted: true }, () =>
        recovery.pending || entry.draft ? recoverEntry(api, { ...snapshot, submitted: recovery.pending }) : Promise.resolve(undefined),
      () => api.request<SaveResult>(draftEntryPath(api, snapshot, date), { method: "PUT", body }));
      Keyboard.dismiss();
      onGuard(false, false);
      onSaved(result.id, result.date, entry.metric, another);
    });
  }
  const visible = form.definition.fields.filter(field => !field.showIf || values[field.showIf.id] === field.showIf.value);
  const localError = !!error?.field && (error.field === "date" || error.field === "attachments" && !!form.attachmentMode ||
    visible.some(field => field.id === error.field));
  const hasFeedback = recovery.storageWarning || recovery.pending && !saving || error && !localError;
  return <EntryPage fields={visible} error={localError ? error : undefined}
    footer={<FormActions cancel={back} save={() => save(false)} saveAnother={repeatable ? () => save(true) : undefined}
    label={entry.id ? "Save changes" : metric === "accounts" ? "Save expense" : metric === "work-log" ? "Save work"
      : metric === "stores" ? "Save usage" : "Save entry"}
    busy={saving} disabled={preparing}
    feedback={hasFeedback ? <>
      {recovery.storageWarning && recovery.storageWarning !== error?.message && <Copy tone="error">{recovery.storageWarning}</Copy>}
      {recovery.pending && !saving && <Copy small tone="muted">The last save may have gone through. Tap Save to check and retry.</Copy>}
      {error && !localError && <Copy tone="error">{error.message}</Copy>}
    </> : undefined} />}>
    <Title>{entry.id ? form.label : metric === "accounts" ? "Add expense" : metric === "stores" ? "Record usage"
      : metric === "work-log" ? "Record work" : metric === "issues" ? "Report issue" : form.label}</Title>
    {entry.afterSave && <SavedFeedback />}
    <View style={{ gap: 12 }}>
      <EntryDate day={date} today={today} minimum={form.minimumDay} disabled={disabled} editable={form.allowDateChange}
        select={next => { setDate(next); setError(undefined); }} error={error?.field === "date" ? error.message : undefined} />
      {metric === "work-log" && <DetailLine label="Work item" value={form.label} />}
      {visible.map(field => <FieldInput key={field.id} api={api} siteId={site.id} today={today} field={field} value={values[field.id] ?? ""}
        disabled={disabled} error={error?.field === field.id ? error.message : undefined}
        decimal={material && field.id === "quantity" || form.attachmentMode === "bill" && field.id === "amount" ||
          metric === "work-log" && field.id === "work_sheet_quantity"}
        change={value => { setValues(current => ({ ...current, [field.id]: value })); setError(undefined); }} />)}
      {form.stock && <Copy small tone="muted">Available for this entry · {number.format(form.stock.available)} {form.stock.unit}</Copy>}
    </View>
    {form.attachmentMode && <AttachmentEditor api={api} basePath={entry.id ? path(api, site, "/media", entry.metric, form.date, entry.id) : undefined}
      bill={form.attachmentMode === "bill"} attachments={attachments}
      update={items => { setAttachments(items); if (error?.field === "attachments") setError(undefined); }}
      add={source => void attach(source)} disabled={disabled} preparing={preparing}
      error={error?.field === "attachments" ? error.message : undefined} />}
  </EntryPage>;
}
