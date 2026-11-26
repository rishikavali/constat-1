import { useMemo, useRef, useState } from "react";
import { Keyboard, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { Plus } from "lucide-react-native";
import type { AttachmentDraft, EntryForm, EntryLink, EntrySave, RecordsDay, Site } from "../shared/contracts";
import { errorMessage, MobileApi, useResource } from "./client";
import { DateBar, EntryDate, formatDay } from "./dates";
import { useDraftSave, useLocalDraft, type FormGuard } from "./draft";
import type { EntryDraft } from "./draft-model";
import { checkEntryDraft, draftEntryPath, entryTemplate, recoverEntry, type SaveResult } from "./draft-recovery";
import type { DraftStorage } from "./draft-storage";
import { EntryPage, SavedFeedback } from "./entry-form";
import { FieldInput, displayField, OptionSheet } from "./fields";
import { AttachmentEditor, pickAttachment, SavedAttachments, type AttachmentSource } from "./recording-media";
import { matchesRegister, RegisterHeader, RegisterTable, RegisterToolbar, WorkspaceFootnote } from "./register";
import { Button, Card, Copy, Failure, FormActions, Loading, Notice, Page, Title } from "./ui";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
type Context = { api: MobileApi; site: Site; today: string; day: string };
export type RecordingEntry = EntryLink & { draft?: EntryDraft };
type Props = Context & {
  metric: string; entry?: RecordingEntry; chooseWorkItem?: boolean; selectDay: (day: string) => void; open: (entry: RecordingEntry) => void;
  onSaved: (id: string, date: string, metric: string, another: boolean) => void;
  store: DraftStorage; onGuard: FormGuard; back: () => void;
};
function path(api: MobileApi, site: Site, resource: string, metric: string, day: string, id?: string) {
  return api.sitePath(site.id, "records" + resource, day) + "&metric=" + encodeURIComponent(metric) +
    (id ? "&id=" + encodeURIComponent(id) : "");
}

export function Recording(props: Props) {
  const [search, setSearch] = useState("");
  return props.entry ? <Entry key={props.entry.metric + ":" + (props.entry.draft?.key ?? props.entry.id ?? props.entry.afterSave) + ":" + props.entry.editing}
    {...props} entry={props.entry} />
    : <Register {...props} search={search} setSearch={setSearch} />;
}

function Register({ api, site, today, day, metric, chooseWorkItem, selectDay, open, search, setSearch }: Props & {
  search: string; setSearch: (value: string) => void;
}) {
  const [choosing, setChoosing] = useState(!!chooseWorkItem);
  const result = useResource<RecordsDay>(api, path(api, site, "", metric, day));
  const data = result.data;
  const create = (target: string) => { setChoosing(false); open({ metric: target, editing: true }); };
  const action = data?.workItems ? "Add entry" : metric === "issues" ? "Report issue"
    : metric === "stores" ? "Record usage" : metric === "accounts" ? "Record expense"
      : metric === "daily-work-notes" ? "Add Work Diary" : "Add entry";
  return <Page>
    <RegisterHeader title={data?.label ?? "Records"} metric={metric} description={data?.description} />
    <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} />
    {result.loading && <Loading label="Loading records…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {data && <>
      {data.notice && <Notice>{data.notice}</Notice>}
      <RegisterToolbar value={search} change={setSearch}
        action={data.canAdd && <Button testID="register-add" label={action} icon={Plus}
          kind="primary" onPress={() => data.workItems ? setChoosing(true) : create(metric)} />} />
      <RegisterTable key={day + ":" + search} rows={data.records.filter(record => matchesRegister(record, search))}
        columns={data.columns} serial={data.serial} empty={search.trim() ? "No matching records." : undefined}
        onOpen={record => open({ id: record.id, metric: record.metric, editing: false })} />
      {choosing && data.workItems && <OptionSheet name="Choose work item" options={data.workItems} selected=""
        select={create} close={() => setChoosing(false)}>{chooseWorkItem && <SavedFeedback />}</OptionSheet>}
    </>}
    <WorkspaceFootnote />
  </Page>;
}

function Entry(props: Props & { entry: RecordingEntry }) {
  const { api, site, day, entry, open } = props;
  const formDay = entry.draft?.revision ? entry.draft.baseDate : day;
  const result = useResource<EntryForm>(api, path(api, site, "/entry", entry.metric, formDay, entry.id));
  if (result.loading) return <Loading label="Opening entry…" />;
  if (result.error) return <Page>{entry.afterSave && <SavedFeedback />}<Failure message={result.error} retry={result.retry} /></Page>;
  const form = result.data;
  if (!form) return null;
  if (entry.draft) {
    try { checkEntryDraft(entry.draft, form); }
    catch (error) { return <Page><Notice>{errorMessage(error)}</Notice></Page>; }
  }
  if (entry.editing && form.canEdit) return <Editor {...props} form={form} />;
  return <Page>
    <Title>{form.label}</Title>
    <Copy tone="muted">{formatDay(form.date)}</Copy>
    {entry.saved && <View accessibilityLiveRegion="polite"><Copy tone="muted">Entry saved.</Copy></View>}
    <Card>
      {form.details.map(({ field, value }) => <View key={field.id} style={{ gap: 3 }}>
        <Copy small tone="muted">{field.name}{field.unit && !field.name.includes("(" + field.unit + ")") ? " (" + field.unit + ")" : ""}</Copy>
        <Copy>{displayField(field, value)}</Copy>
      </View>)}
      {form.individualValue && <>
        <Copy small tone="muted">Rate / {form.individualValue.unit}</Copy><Copy>{money.format(form.individualValue.rate)}</Copy>
        <Copy small tone="muted">Entry value</Copy><Copy>{money.format(form.individualValue.value)}</Copy>
      </>}
    </Card>
    <SavedAttachments api={api} attachments={form.attachments} basePath={path(api, site, "/media", entry.metric, day, entry.id)} />
    {form.notice && <Copy tone="muted">{form.notice}</Copy>}
    {form.canEdit && <Button testID="record-edit" label="Edit entry" kind="primary" onPress={() => open({ ...entry, editing: true, saved: false })} />}
  </Page>;
}

function Editor({ api, site, today, metric, form, entry, onGuard, onSaved, back, store }: Props & { form: EntryForm; entry: RecordingEntry }) {
  const [key] = useState(() => entry.draft?.key ?? randomUUID());
  const [date, setDate] = useState(entry.draft?.date ?? form.date);
  const [values, setValues] = useState(entry.draft?.values ?? form.values);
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
    label={entry.id ? "Save changes" : "Save entry"}
    busy={saving} disabled={preparing}
    feedback={hasFeedback ? <>
      {recovery.storageWarning && recovery.storageWarning !== error?.message && <Copy tone="error">{recovery.storageWarning}</Copy>}
      {recovery.pending && !saving && <Copy small tone="muted">The last save may have gone through. Tap Save to check and retry.</Copy>}
      {error && !localError && <Copy tone="error">{error.message}</Copy>}
    </> : undefined} />}>
    <Title>{form.label}</Title>
    {entry.afterSave && <SavedFeedback />}
    <Card>
      <EntryDate day={date} today={today} minimum={form.minimumDay} disabled={disabled} editable={form.allowDateChange}
        select={next => { setDate(next); setError(undefined); }} error={error?.field === "date" ? error.message : undefined} />
      {visible.map(field => <FieldInput key={field.id} api={api} siteId={site.id} today={today} field={field} value={values[field.id] ?? ""}
        disabled={disabled} error={error?.field === field.id ? error.message : undefined}
        decimal={material && field.id === "quantity" || form.attachmentMode === "bill" && field.id === "amount" ||
          metric === "work-log" && field.id === "work_sheet_quantity"}
        change={value => { setValues(current => ({ ...current, [field.id]: value })); setError(undefined); }} />)}
      {form.stock && <Copy small tone="muted">Available for this entry · {number.format(form.stock.available)} {form.stock.unit}</Copy>}
    </Card>
    {form.attachmentMode && <AttachmentEditor bill={form.attachmentMode === "bill"} attachments={attachments}
      update={items => { setAttachments(items); if (error?.field === "attachments") setError(undefined); }}
      add={source => void attach(source)} disabled={disabled} preparing={preparing}
      error={error?.field === "attachments" ? error.message : undefined} />}
  </EntryPage>;
}
