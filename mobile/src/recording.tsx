import { useRef, useState } from "react";
import { View } from "react-native";
import { Plus } from "lucide-react-native";
import type { AttachmentDraft, EntryForm, EntryLink, EntrySave, RecordsDay, Site } from "../shared/contracts";
import { errorMessage, MobileApi, useResource } from "./client";
import { DateBar, DateChoice, formatDay } from "./dates";
import { useDraftSave } from "./draft";
import { FieldInput, displayField, OptionSheet } from "./fields";
import { AttachmentEditor, pickAttachment, SavedAttachments, type AttachmentSource } from "./recording-media";
import { matchesRegister, RegisterHeader, RegisterTable, RegisterToolbar, WorkspaceFootnote } from "./register";
import { Button, Card, Copy, Failure, FieldLabel, FormActions, Loading, Notice, Page, Title, ui } from "./ui";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
type Context = { api: MobileApi; site: Site; today: string; day: string };
type Props = Context & {
  metric: string; entry?: EntryLink; selectDay: (day: string) => void; open: (entry: EntryLink) => void;
  onSaved: (id: string, date: string, metric: string) => void; onGuard: (dirty: boolean, busy: boolean) => void; back: () => void;
};
function path(api: MobileApi, site: Site, resource: string, metric: string, day: string, id?: string) {
  return api.sitePath(site.id, "records" + resource, day) + "&metric=" + encodeURIComponent(metric) +
    (id ? "&id=" + encodeURIComponent(id) : "");
}

export function Recording(props: Props) {
  const [search, setSearch] = useState("");
  return props.entry ? <Entry key={props.entry.metric + ":" + props.entry.id + ":" + props.entry.editing} {...props} entry={props.entry} />
    : <Register {...props} search={search} setSearch={setSearch} />;
}

function Register({ api, site, today, day, metric, selectDay, open, search, setSearch }: Props & {
  search: string; setSearch: (value: string) => void;
}) {
  const [choosing, setChoosing] = useState(false);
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
        select={create} close={() => setChoosing(false)} />}
    </>}
    <WorkspaceFootnote />
  </Page>;
}

function Entry(props: Props & { entry: EntryLink }) {
  const { api, site, day, entry, open } = props;
  const result = useResource<EntryForm>(api, path(api, site, "/entry", entry.metric, day, entry.id));
  if (result.loading) return <Loading label="Opening entry…" />;
  if (result.error) return <Failure message={result.error} retry={result.retry} />;
  const form = result.data;
  if (!form) return null;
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

function Editor({ api, site, today, form, entry, onGuard, onSaved, back }: Props & { form: EntryForm; entry: EntryLink }) {
  const [date, setDate] = useState(form.date);
  const [values, setValues] = useState(form.values);
  const [attachments, setAttachments] = useState<AttachmentDraft[]>(form.attachments);
  const [preparing, setPreparing] = useState(false);
  const preparingNow = useRef(false);
  const dirty = date !== form.date || Object.entries(values).some(([id, value]) => value !== form.values[id]) ||
    attachments.length !== form.attachments.length || attachments.some((item, index) =>
      item.base64 || item.id !== form.attachments[index]?.id || item.caption !== form.attachments[index]?.caption);
  const submission = useDraftSave(dirty, onGuard, preparing);
  const { saving, error, setError } = submission;
  const disabled = saving || preparing;

  async function attach(source: AttachmentSource) {
    if (preparingNow.current || saving) return;
    preparingNow.current = true;
    onGuard(dirty, true);
    setPreparing(true);
    setError(undefined);
    try {
      const selected = await pickAttachment(source, form.attachmentMode === "bill");
      if (selected) setAttachments(current => form.attachmentMode === "bill" ? [selected] : [...current, selected]);
    } catch (cause) { setError({ message: errorMessage(cause), field: "attachments" }); }
    finally { setPreparing(false); preparingNow.current = false; }
  }

  function save() {
    if (preparingNow.current) return;
    void submission.save(async () => {
      const body: EntrySave = { id: form.id, revision: form.revision, version: form.definition.version, values,
        ...(form.attachmentMode ? { attachments } : {}) };
      const result = await api.request<{ id: string; date: string }>(path(api, site, "/entry", entry.metric, date), { method: "PUT", body });
      onGuard(false, false);
      onSaved(result.id, result.date, entry.metric);
    });
  }
  const visible = form.definition.fields.filter(field => !field.showIf || values[field.showIf.id] === field.showIf.value);
  const localError = error?.field && ["date", "attachments", ...visible.map(field => field.id)].includes(error.field);
  return <Page footer={<FormActions cancel={back} save={save} label={entry.id ? "Save changes" : "Save entry"}
    busy={saving} disabled={disabled}
    feedback={error && <Copy tone="error">{localError ? "Review the field marked above." : error.message}</Copy>} />}>
    <Title>{form.label}</Title>
    <Card>
      <View style={ui.stack}>
        <FieldLabel required>Date</FieldLabel>
        {form.allowDateChange ? <DateChoice day={date} fallback={today} maximum={today} minimum={form.minimumDay} disabled={disabled}
          label="Date" select={next => { setDate(next); setError(undefined); }} /> : <Copy tone="muted">{formatDay(date)}</Copy>}
        {error?.field === "date" && <Copy tone="error">{error.message}</Copy>}
      </View>
      {visible.map(field => <FieldInput key={field.id} api={api} siteId={site.id} today={today} field={field} value={values[field.id] ?? ""}
        disabled={disabled} error={error?.field === field.id ? error.message : undefined}
        change={value => { setValues(current => ({ ...current, [field.id]: value })); setError(undefined); }} />)}
      {form.stock && <Copy small tone="muted">Available for this entry · {number.format(form.stock.available)} {form.stock.unit}</Copy>}
    </Card>
    {form.attachmentMode && <AttachmentEditor bill={form.attachmentMode === "bill"} attachments={attachments}
      update={setAttachments} add={source => void attach(source)} disabled={disabled} preparing={preparing}
      error={error?.field === "attachments" ? error.message : undefined} />}
  </Page>;
}
