import { useMemo, useRef, useState, type ReactNode } from "react";
import { Keyboard, Text, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { FileText, Lock, Minus, Plus } from "lucide-react-native";
import type { AttachmentDraft, EntryForm, EntryLink, EntrySave, HistoryRange, MaterialMovement, RecordRow, RecordsDay, Site } from "../shared/contracts";
import { errorMessage, MobileApi, useResource } from "./client";
import { EntryDate, formatDay, HistoryFilter } from "./dates";
import { useDraftSave, useLocalDraft, type FormGuard } from "./draft";
import type { EntryDraft } from "./draft-model";
import { checkEntryDraft, draftEntryPath, entryTemplate, recoverEntry, type SaveResult } from "./draft-recovery";
import type { DraftStorage } from "./draft-storage";
import { EntryPage, EntryTop, SavedFeedback } from "./entry-form";
import { FieldInput, displayField, OptionSheet } from "./fields";
import { AttachmentEditor, pickAttachment, SavedAttachments, type AttachmentSource } from "./recording-media";
import { ReferenceList } from "./reference-register";
import { DetailLine, HistoryList, historySubtitle, RegisterHeader, RegisterSearch } from "./register";
import { useRegisterHistory } from "./register-history";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { canShowWorkValues } from "./work-value-access";
import { Button, Copy, Failure, FormActions, Group, Loading, Notice, Page, ReadFailure, ScreenLayer, Sheet, Title, ui, useTheme } from "./ui";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const expenseMoney = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
type Context = { api: MobileApi; site: Site; today: string; initialDay?: string };
export type RecordingEntry = EntryLink & { draft?: EntryDraft };
type Props = Context & {
  metric: string; label?: string; entry?: RecordingEntry; chooseWorkItem?: "new" | "another"; nextWorkDay?: string; refresh?: number;
  initialWorkItem?: { id: string; label: string };
  open: (entry: RecordingEntry) => void; openAttendanceDay?: (day: string) => void; suspended?: boolean; authorized: boolean;
  onSaved: (id: string, date: string, metric: string, another: boolean) => void;
  store: DraftStorage; onGuard: FormGuard; back: () => void; openJournal?: () => void;
};
function path(api: MobileApi, site: Site, resource: string, metric: string, day: string, id?: string) {
  return api.sitePath(site.id, "records" + resource, day) + "&metric=" + encodeURIComponent(metric) +
    (id ? "&id=" + encodeURIComponent(id) : "");
}

export function Recording(props: Props) {
  const [search, setSearch] = useState("");
  const [range, setRange] = useState<HistoryRange | undefined>(() =>
    props.initialDay ? { from: props.initialDay, to: props.initialDay } : undefined);
  const [inventory, setInventory] = useState(false);
  const [workItem, setWorkItem] = useState(props.initialWorkItem);
  const entry = props.entry;
  const hasInventory = props.metric === "stores" && props.site.canViewStoresInventory;
  const tabs = hasInventory && <View style={ui.row}>
    <Button testID="stores-usage" label="Daily usage" flex selected={!inventory} onPress={() => setInventory(false)} />
    <Button testID="stores-inventory" label="Inventory" flex selected={inventory} onPress={() => setInventory(true)} />
  </View>;
  return <View style={ui.fill}>
    <ScreenLayer hidden={!!entry || inventory} keepVisible={entry?.editing}>
      <Register {...props} range={range} setRange={setRange} visible={!entry && !inventory && !props.suspended} search={search} setSearch={setSearch} workItem={workItem} clearItem={() => setWorkItem(undefined)} controls={tabs} />
    </ScreenLayer>
    {inventory && hasInventory && <ReferenceList api={props.api} site={props.site}
      metric={{ id: "stores", name: props.label ?? "Stores" }} controls={tabs} refresh={props.refresh} />}
    {entry && <Entry key={entry.metric + ":" + (entry.draft?.key ?? entry.id ?? entry.afterSave) + ":" + entry.editing}
      {...props} entry={entry} />}
  </View>;
}

function ledgerSummary(data: RecordsDay | undefined, metric: string, row: RecordRow) {
  const cells = row.cells;
  const firstValue = data?.columns.find(column => column.numeric);
  const primary = data?.columns.find(column => column.primary);
  const base = {
    title: (primary && cells[primary.key]) || row.title, date: cells.date, supporting: row.detail,
    value: row.value ?? (firstValue && cells[firstValue.key]), icon: trackingRegisterIcon(metric),
  };
  if (data?.materialMovements) return { ...base, value: cells.type === "Received" && row.value ? "+" + row.value : row.value };
  switch (metric) {
    case "accounts": return { title: base.title, value: base.value,
      supporting: cells.bill ? "Bill attached" : undefined, supportingIcon: cells.bill ? FileText : undefined };
    case "issues": return { ...base, supporting: [cells.assignedTo, cells.due && "Due " + cells.due].filter(Boolean).join(" · "),
      value: cells.status, status: true };
    case "stores": return { ...base, status: true };
    case "attendance": return { ...base, supporting: cells.notes, status: true };
    case "daily-work-notes": return { ...base, title: row.detail || row.title, supporting: undefined, value: cells.photos };
    default: return base;
  }
}

function Register({ api, site, today, metric, label, chooseWorkItem, nextWorkDay, refresh, open, search, setSearch, openJournal, workItem, clearItem,
  controls, range, setRange, openAttendanceDay, visible, authorized }: Props & {
  search: string; setSearch: (value: string) => void; workItem?: Props["initialWorkItem"]; clearItem: () => void; controls?: ReactNode;
  range?: HistoryRange; setRange: (range?: HistoryRange) => void; visible: boolean;
}) {
  const [choosing, setChoosing] = useState(false);
  const [dismissed, setDismissed] = useState<number>();
  const chooseDirect = !!chooseWorkItem && dismissed !== (refresh ?? 0);
  const recordDay = (chooseDirect ? nextWorkDay : undefined) ?? (range && range.from === range.to ? range.from : today);
  const base = api.sitePath(site.id, "records") + "?view=history&metric=" + encodeURIComponent(metric) +
    (workItem ? "&item=" + encodeURIComponent(workItem.id) : "");
  const result = useRegisterHistory<RecordRow, RecordsDay>(api, base, range, recordDay, search, refresh, authorized, visible);
  const { data } = result;
  const create = (target: string, movement?: MaterialMovement) => {
    setChoosing(false);
    open({ metric: target, date: recordDay, editing: true, movement });
  };
  const action = data?.materialMovements ? "Record material movement" : data?.workItems ? "Record work" : metric === "issues" ? "Report issue"
    : metric === "stores" ? "Record usage" : metric === "accounts" ? "Add expense"
      : metric === "daily-work-notes" ? "Add note" : metric === "attendance" ? "Mark attendance" : "Add entry";
  const add = visible && data?.canAdd && !choosing && !chooseDirect ? () => {
    if (openAttendanceDay) openAttendanceDay(recordDay);
    else if (data.workItems || data.materialMovements) setChoosing(true);
    else create(metric);
  } : undefined;
  const searchLabel = metric === "accounts" ? "Search expenses" : metric === "issues" ? "Search issues"
    : metric === "stores" ? "Search items" : metric === "work-log" ? "Search work items"
      : metric === "attendance" ? "Search attendance" : "Search entries";
  const expenses = metric === "accounts";
  const heading = <RegisterHeader title={data?.label ?? label ?? "Records"}
    description={historySubtitle(range) ?? (metric.startsWith("custom:") ? data?.description : undefined)}
    control={<HistoryFilter range={range} today={today} minimum={site.earliestDay} change={setRange} />} />;
  const searchInput = <RegisterSearch value={search} change={setSearch} label={searchLabel} inline={expenses} />;
  return <>
    <HistoryList result={result} visible={visible}
      days={expenses ? { date: row => row.date, today } : undefined}
      top={expenses && <View style={{ gap: 12, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12 }}>
        {heading}
        <View style={ui.row}>
          <View style={ui.fill}>{searchInput}</View>
          {add && <Button testID="register-add" label="Add" accessibilityLabel={action} kind="primary" icon={Plus}
            onPress={() => { Keyboard.dismiss(); add(); }} />}
        </View>
      </View>}
      search={expenses ? undefined : searchInput}
      recordAction={!expenses && add ? { label: action, open: add } : undefined}
      empty={result.pageError ? "Search interrupted." : search.trim() ? "No matching records." : "No records in this period."}
      summary={row => ledgerSummary(data, metric, row)}
      open={record => open({ id: record.id, date: record.date, metric: record.metric, editing: false })}
      header={<>
        {!expenses && heading}
        {controls}
        {workItem && <View style={ui.wrap}><Copy tone="muted" small>{workItem.label}</Copy>
          <Button kind="text" compact label="Clear work item filter" onPress={clearItem} /></View>}
        {result.loading && <Loading label="Loading records…" />}
        <ReadFailure {...result} />
        {data?.notice && <Notice>{data.notice}</Notice>}
        {data && openJournal && <View style={{ alignSelf: "flex-start" }}>
          <Button testID="register-open-journal" label="Site journal" icon={trackingRegisterIcon("daily-work-notes")} onPress={openJournal} />
        </View>}
      </>} />
    {data && <>
      {visible && choosing && data.canAdd && data.materialMovements &&
        <Sheet title="Record material movement" close={() => setChoosing(false)}>
          <Button testID="register-receive" label="Received" icon={Plus} onPress={() => create(metric, "Received")} />
          <Button testID="register-consume" label="Consumed" icon={Minus} onPress={() => create(metric, "Consumed")} />
        </Sheet>}
      {visible && (choosing || chooseDirect) && data.workItems && <OptionSheet name="Choose work item" options={data.workItems} selected=""
        select={create} close={() => { setChoosing(false); setDismissed(refresh ?? 0); }}>{chooseDirect && chooseWorkItem === "another" && <SavedFeedback />}</OptionSheet>}
    </>}
  </>;
}

function Entry(props: Props & { entry: RecordingEntry }) {
  const { api, site, today, initialDay, entry, open } = props;
  const expense = entry.metric === "accounts";
  const newExpense = expense && !entry.id;
  const header = entry.editing && <EntryTop title={newExpense ? props.label ?? "Daily Expenses" : props.label}
    subtitle={newExpense ? expenseSite(site) : undefined} close={props.back} />;
  const color = useTheme();
  const formDay = entry.draft?.revision ? entry.draft.baseDate : entry.date ?? initialDay ?? today;
  const entryPath = path(api, site, "/entry", entry.metric, formDay, entry.id);
  const result = useResource<EntryForm>(api, entry.editing ? entryPath + "&quantitiesOnly=1" : entryPath, entry.editing ? 0 : props.refresh, { fresh: entry.editing });
  const message = result.loading ? <Loading label="Opening entry…" />
    : result.error ? <Failure message={result.error} retry={result.retry} /> : null;
  if (message) return <Page header={header}>{entry.afterSave && <SavedFeedback />}{message}</Page>;
  const form = result.data;
  if (!form) return null;
  if (entry.draft) {
    try { checkEntryDraft(entry.draft, form); }
    catch (error) { return <Page header={header}><Notice>{errorMessage(error)}</Notice></Page>; }
  }
  if (entry.editing && form.canEdit) return <Editor {...props} form={form} />;
  const titleField = { accounts: "description", issues: "title", stores: "storeItemId", attendance: "employeeId" }[entry.metric];
  const title = form.details.find(item => item.field.id === titleField);
  const name = title ? displayField(title.field, title.value) : form.label;
  const amount = expense && form.details.find(item => item.field.id === "amount");
  const value = amount && (Number.isFinite(Number(amount.value)) ? expenseMoney.format(Number(amount.value)) : displayField(amount.field, amount.value));
  const material = form.definition.fields.some(field => field.id === "type" && field.options?.some(option => option.id === "Consumed"));
  const details = expense ? form.details.filter(({ field }) => !["description", "amount", "date"].includes(field.id)) : form.details;
  const detailLines = details.map(({ field, value }) => <DetailLine key={field.id} wide={field.multiline} numeric={field.dataType === "number"}
    testID={"entry-detail-" + field.id} label={expense && field.id === "type" ? "Entry type"
      : field.name + (field.unit && !field.name.includes("(" + field.unit + ")") ? " (" + field.unit + ")" : "")}
    value={displayField(field, value)} />);
  return <Page header={header} contentContainerStyle={expense ? { paddingHorizontal: 20, paddingTop: 18, gap: 13 } : undefined}>
    <View style={{ gap: 2 }}>
      <Copy small tone="muted">{formatDay(form.date)}</Copy>
      <Title icon={expense ? undefined : trackingRegisterIcon(entry.metric)}>{name}</Title>
    </View>
    {value && <View style={{ gap: 2 }}>
      <Copy small tone="muted">Amount</Copy>
      <Text testID="entry-detail-amount" style={[font.bold, font.tabular,
        { color: color.text, fontSize: 42, lineHeight: 49, letterSpacing: -1 }]} selectable>{value}</Text>
    </View>}
    {(!expense || !!details.length) && <Group raised={!expense} style={{ paddingHorizontal: 12, borderRadius: expense ? 12 : 18 }}>
      {!expense && <DetailLine label="Date" value={formatDay(form.date)} />}
      {detailLines}
      {canShowWorkValues(site) && form.individualValue && <>
        <DetailLine label={"Rate / " + form.individualValue.unit} value={money.format(form.individualValue.rate)} numeric />
        <DetailLine label="Entry value" value={money.format(form.individualValue.value)} numeric />
      </>}
    </Group>}
    <SavedAttachments api={api} attachments={form.attachments} bill={form.attachmentMode === "bill"}
      basePath={path(api, site, "/media", entry.metric, form.date, entry.id)} />
    {form.notice && (expense ? <View style={[ui.row, { alignItems: "flex-start" }]}>
      <Lock aria-hidden size={14} color={color.muted} style={{ marginTop: 3 }} />
      <View style={ui.fill}><Copy small tone="muted">{form.notice}</Copy></View>
    </View> : <Copy tone="muted">{form.notice}</Copy>)}
    {!entry.editing && form.canEdit && <Button testID="record-edit" label="Edit record" kind="primary"
      onPress={() => open({ ...entry, editing: true, saved: false })} />}
    {!entry.editing && form.canEdit && entry.saved && (entry.metric === "accounts" || material) &&
      <Button testID="record-add-another" label="Add another" kind="text" subdued onPress={() =>
        open({ metric: entry.metric, date: form.date, editing: true, afterSave: form.id, movement: form.values.type === "Consumed" ? "Consumed" :
          material ? "Received" : undefined })} />}
    {/* Keep the actions in place when the confirmation expires. */}
    {entry.saved && <SavedFeedback />}
  </Page>;
}

function expenseSite(site: Site) {
  return [site.companyName, site.name].filter(Boolean).join(" · ");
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
  const submission = useDraftSave(guarded, onGuard, preparing, recovery.actions);
  const { saving, error, setError } = submission;
  const disabled = saving || preparing || !!recovery.pending;

  async function attach(source: AttachmentSource) {
    if (preparingNow.current || disabled) return;
    preparingNow.current = true;
    onGuard(guarded, true, recovery.actions);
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
  const newExpense = metric === "accounts" && !entry.id;
  const visible = form.definition.fields.filter(field => !field.showIf || values[field.showIf.id] === field.showIf.value);
  if (newExpense) visible.sort((a, b) => Number(b.id === "amount") - Number(a.id === "amount"));
  const localError = !!error?.field && (error.field === "date" || error.field === "attachments" && !!form.attachmentMode ||
    visible.some(field => field.id === error.field));
  const fields = <>
    <EntryDate inline={!newExpense} fullWidth={newExpense} day={date} today={today} minimum={form.minimumDay}
      disabled={disabled} editable={form.allowDateChange} select={next => { setDate(next); setError(undefined); }}
      error={error?.field === "date" ? error.message : undefined} />
    {metric === "work-log" && <DetailLine label="Work item" value={form.label} />}
    {visible.map(field => <FieldInput key={field.id} api={api} siteId={site.id} today={today} field={field} value={values[field.id] ?? ""}
      disabled={disabled} prominent={metric === "accounts" && field.id === "amount" || metric === "work-log" && field.id === "work_sheet_quantity"}
      error={error?.field === field.id ? error.message : undefined} currencyInline={newExpense && field.id === "amount"}
      multiline={newExpense && field.id === "description" ? true : undefined}
      placeholder={newExpense ? field.id === "description" ? "e.g. Fuel for the site pump" : field.id === "amount" ? "0.00" : undefined : undefined}
      decimal={material && field.id === "quantity" || form.attachmentMode === "bill" && field.id === "amount" ||
        metric === "work-log" && field.id === "work_sheet_quantity"}
      change={value => { setValues(current => ({ ...current, [field.id]: value })); setError(undefined); }} />)}
    {form.stock && <Copy small tone="muted">Available for this entry · {number.format(form.stock.available)} {form.stock.unit}</Copy>}
    {form.attachmentMode && <AttachmentEditor api={api} basePath={entry.id ? path(api, site, "/media", entry.metric, form.date, entry.id) : undefined}
      bill={form.attachmentMode === "bill"} required={form.attachmentMode === "bill" && !entry.id} attachments={attachments}
      attachmentRow={newExpense} update={items => { setAttachments(items); if (error?.field === "attachments") setError(undefined); }}
      add={source => void attach(source)} disabled={disabled} preparing={preparing}
      error={error?.field === "attachments" ? error.message : undefined} />}
  </>;
  return <EntryPage fields={visible} error={localError ? error : undefined} siteName={site.name} close={back}
    contextTitle={newExpense ? form.label : undefined} contextSubtitle={newExpense ? expenseSite(site) : undefined}
    heading={entry.id ? metric === "accounts" ? "Edit expense" : form.label : metric === "accounts" ? "New expense" :
      metric === "stores" ? "Record usage" : metric === "work-log" ? "Record work" : metric === "issues" ? "Report issue" : form.label}
    footer={<FormActions save={() => save(false)} saveAnother={repeatable ? () => save(true) : undefined}
    label={entry.id ? "Save changes" : metric === "accounts" ? "Save expense" : metric === "work-log" ? "Save record"
      : metric === "stores" ? "Save usage" : "Save entry"}
    busy={saving} disabled={preparing} draft={recovery} dirty={dirty} error={error?.message} errorShownAtField={localError} />}>
    {entry.afterSave && <SavedFeedback />}
    {newExpense ? <View style={{ gap: 14 }}>{fields}</View> : <Group raised style={{ gap: 6, padding: 12 }}>{fields}</Group>}
  </EntryPage>;
}
