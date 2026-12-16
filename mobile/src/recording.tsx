import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Keyboard, Text, TextInput, View, useWindowDimensions } from "react-native";
import { blankLabourZone, labourDescriptionLimit, labourZoneDrafts, labourZoneLimit, labourZoneTotal, parseLabourZoneDrafts,
  type LabourZoneDraft } from "../../shared/labour-zones";
import { randomUUID } from "expo-crypto";
import { ChevronRight, FileText, Lock, Minus, Plus, Trash2 } from "lucide-react-native";
import type { AttachmentDraft, EntryForm, EntryLink, EntrySave, Field, HistoryRange, MaterialMovement, RecordRow, RecordsDay, Site } from "../shared/contracts";
import { errorMessage, MobileApi, useResource } from "./client";
import { EntryDate, formatDay, HistoryFilter } from "./dates";
import { useDraftSave, useLocalDraft, type FormGuard } from "./draft";
import type { EntryDraft } from "./draft-model";
import { checkEntryDraft, draftEntryPath, entryTemplate, recoverEntry, type SaveResult } from "./draft-recovery";
import type { DraftStorage } from "./draft-storage";
import { EntryPage, EntryTop, SavedFeedback } from "./entry-form";
import { FieldInput, displayField, OptionSheet } from "./fields";
import { isBuiltInMaterial, MaterialDetails, materialFieldLayout, MaterialFields, MaterialMovementSheet, materialSummary } from "./materials";
import { AttachmentEditor, DiaryThumbnail, pickAttachment, SavedAttachments, type AttachmentSource } from "./recording-media";
import { ReferenceList } from "./reference-register";
import { DetailLine, HistoryList, historySubtitle, RegisterHeader, RegisterIcon, RegisterSearch } from "./register";
import { useRegisterHistory } from "./register-history";
import { OperationDetails, operationFieldOrder, OperationFields, storeIcon, StoresTabs } from "./site-operations";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { diaryIcon, DiaryRecordDetails, WorkItemCard, workItemIcon, WorkRecordDetails } from "./work-log";
import { Button, Copy, Failure, FieldLabel, FormActions, Group, Loading, Notice, Page, ReadFailure, ScreenLayer, Sheet, Title, ui, useTheme } from "./ui";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const expenseMoney = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
type Context = { api: MobileApi; site: Site; today: string; initialDay?: string };
export type RecordingEntry = EntryLink & { draft?: EntryDraft };
type Props = Context & {
  metric: string; label?: string; entry?: RecordingEntry; chooseWorkItem?: "another"; nextWorkDay?: string; refresh?: number;
  openDayRecord?: boolean;
  open: (entry: RecordingEntry) => void; openAttendanceDay?: (day: string) => void; suspended?: boolean; authorized: boolean;
  onSaved: (id: string, date: string, metric: string, another: boolean) => void;
  store: DraftStorage; onGuard: FormGuard; back: () => void; leave: (action: () => void) => void;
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
  const entry = props.entry;
  const labourDetail = props.metric === "labour" && !!entry && !entry.editing;
  const hasInventory = props.metric === "stores" && !!props.site.canViewStoresInventory;
  const showingInventory = hasInventory && inventory;
  const tabs = hasInventory && <StoresTabs inventory={inventory} change={setInventory} />;
  return <View style={ui.fill}>
    <ScreenLayer hidden={!!entry && (!labourDetail || !!props.openDayRecord) || showingInventory} keepVisible={entry?.editing}>
      <Register {...props} openDayRecord={props.openDayRecord && !entry} range={range} setRange={setRange} visible={(!entry || labourDetail) && !showingInventory && !props.suspended} search={search} setSearch={setSearch} controls={tabs} />
    </ScreenLayer>
    {showingInventory && <ReferenceList api={props.api} site={props.site}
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
  if (isBuiltInMaterial(metric)) return materialSummary(row) ?? base;
  if (data?.materialMovements) return { ...base, value: cells.type === "Received" && row.value ? "+" + row.value : row.value };
  if (metric.startsWith("custom:")) return { ...base, title: row.title === data?.label ? base.title || row.title : row.title, date: undefined };
  switch (metric) {
    case "accounts": return { title: base.title, value: base.value,
      supporting: cells.bill ? "Bill attached" : undefined, supportingIcon: cells.bill ? FileText : undefined };
    case "issues": {
      const [status, overdue] = (cells.status || "").split(" · ");
      return { title: base.title, supporting: [cells.assignedTo, cells.due && "Due " + cells.due].filter(Boolean).join(" · "),
        value: status, status: true, secondaryStatus: overdue };
    }
    case "stores": return { title: row.title, value: row.value, icon: storeIcon, status: true };
    case "attendance": return { ...base, supporting: cells.notes, status: true };
    case "labour": return { title: "Labourers present", value: cells.count ? formatPeople(cells.count) + " people" : "—" };
    case "work-log": return { ...base, title: cells.name || row.title, icon: workItemIcon, date: undefined, supporting: undefined };
    case "daily-work-notes": return { ...base, title: row.detail || row.title,
      icon: diaryIcon, date: formatDay(row.date), supporting: cells.photos, value: undefined };
    default: return base;
  }
}

function formatPeople(value: string) {
  return value && Number.isFinite(Number(value)) ? number.format(Number(value)) : value || "—";
}

function labourTitle(label?: string) {
  return !label || label === "Labour Count / Day" ? "Labour Count" : label;
}

function DiaryHistoryThumbnail({ api, site, row, enabled, refresh }: { api: MobileApi; site: Site; row: RecordRow; enabled: boolean; refresh?: number }) {
  const result = useResource<EntryForm>(api, path(api, site, "/entry", row.metric, row.date, row.id), refresh, { enabled });
  const photo = result.data?.attachments.find(item => item.mime === "image/jpeg");
  return <DiaryThumbnail api={api} site={site} entry={{ id: row.id, date: row.date, photo }} enabled={enabled} />;
}

function Register({ api, site, today, metric, label, chooseWorkItem, nextWorkDay, refresh, open, search, setSearch,
  controls, range, setRange, initialDay, openDayRecord, openAttendanceDay, visible, authorized }: Props & {
  search: string; setSearch: (value: string) => void; controls?: ReactNode;
  range?: HistoryRange; setRange: (range?: HistoryRange) => void; visible: boolean;
}) {
  const [choosing, setChoosing] = useState(false);
  const [dismissed, setDismissed] = useState<number>();
  const chooseDirect = !!chooseWorkItem && dismissed !== (refresh ?? 0);
  const recordDay = (chooseDirect ? nextWorkDay : undefined) ?? (range && range.from === range.to ? range.from : today);
  const base = api.sitePath(site.id, "records") + "?view=history&metric=" + encodeURIComponent(metric);
  const result = useRegisterHistory<RecordRow, RecordsDay>(api, base, range, recordDay, search, refresh, authorized, visible);
  const { data } = result;
  const dayRecord = openDayRecord && visible && range?.from === initialDay && range?.to === initialDay &&
    !result.more && result.records.length === 1 ? result.records[0] : undefined;
  useEffect(() => {
    if (dayRecord && dayRecord.date === initialDay) {
      open({ id: dayRecord.id, date: dayRecord.date, metric: dayRecord.metric, editing: false });
    }
  }, [dayRecord, initialDay, open]);
  const create = (target: string, movement?: MaterialMovement) => {
    setChoosing(false);
    open({ metric: target, date: recordDay, editing: true, movement });
  };
  const builtInMaterial = isBuiltInMaterial(metric);
  const customActivity = metric.startsWith("custom:") && !data?.materialMovements;
  const workSheet = metric === "work-log";
  const diary = metric === "daily-work-notes";
  const action = builtInMaterial ? "Record movement" : data?.materialMovements ? "Record material movement" : data?.workItems ? "Record work" : metric === "issues" ? "Report issue"
    : metric === "stores" ? "Record usage" : metric === "accounts" ? "Add expense"
      : metric === "daily-work-notes" ? "Add note" : metric === "attendance" ? "Mark attendance" : "Add entry";
  const canOpenDay = data && (data.canAdd || diary && !data.notice && !site.readOnly);
  const add = visible && canOpenDay && (workSheet || !choosing && !chooseDirect) ? () => {
    if (openAttendanceDay) openAttendanceDay(recordDay);
    else if (data?.workItems || data?.materialMovements) setChoosing(true);
    else create(metric);
  } : undefined;
  const labour = metric === "labour";
  const siteOperation = metric === "stores" || metric === "issues";
  const searchLabel = builtInMaterial ? "Search movements" : metric === "accounts" ? "Search expenses" : metric === "issues" ? "Search issues"
    : metric === "stores" ? "Search items" : workSheet ? "Search work items" : diary ? "Search diary notes"
      : metric === "attendance" ? "Search attendance" : labour ? "Search labour count" : "Search entries";
  const expenses = metric === "accounts";
  const grouped = expenses || labour || builtInMaterial || workSheet || siteOperation || customActivity;
  const topControls = grouped || diary;
  const namedAction = builtInMaterial || workSheet || diary || siteOperation || customActivity;
  const filter = <HistoryFilter range={range} today={today} minimum={site.earliestDay} change={setRange} />;
  const heading = <RegisterHeader title={data?.label ?? label ?? "Records"}
    description={historySubtitle(range) ?? (metric.startsWith("custom:") ? data?.description : undefined)}
    control={filter} />;
  const searchInput = <RegisterSearch value={search} change={setSearch} label={searchLabel} inline={topControls} />;
  const addButton = add && <Button testID="register-add" label={namedAction ? action : labour ? "Add entry" : "Add"}
    accessibilityLabel={action} kind="primary" icon={Plus} onPress={() => { Keyboard.dismiss(); add(); }} />;
  const count = result.records.length;
  return <>
    <HistoryList result={result} visible={visible}
      days={grouped ? { date: row => row.date, today } : undefined} compactRows={namedAction} hideCount={diary}
      leading={diary ? (row, inView) => row.cells.photos
        ? <DiaryHistoryThumbnail api={api} site={site} row={row} enabled={inView} refresh={refresh} />
        : <RegisterIcon icon={diaryIcon} /> : undefined}
      top={topControls && <View style={{ gap: 12, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12 }}>
        {diary ? <>
          <View style={[ui.wrap, { justifyContent: "space-between" }]}><Title>{data?.label ?? label ?? "Work Diary"}</Title>{addButton}</View>
          {searchInput}
          <View style={ui.between}>{filter}{data && !result.seeking && <Copy tone="muted" small>
            {count} {count === 1 ? "entry" : "entries"}{result.more || result.hasNewer ? " loaded" : ""}
          </Copy>}</View>
        </> : <>
        {namedAction ? <Title>{data?.label ?? label ?? (workSheet ? "Work Sheet"
          : metric === "stores" ? "Stores" : metric === "issues" ? "Site Issues" : "Materials")}</Title>
          : labour ? <Title>{labourTitle(data?.label ?? label)}</Title> : heading}
        {controls}
        <View style={namedAction ? [ui.wrap, { justifyContent: "space-between" }] : labour ? ui.between : ui.row}>
          {expenses ? <View style={ui.fill}>{searchInput}</View> : filter}
          {addButton}
        </View>
        </>}
      </View>}
      search={expenses || diary ? undefined : searchInput}
      recordAction={!topControls && add ? { label: action, open: add } : undefined}
      empty={result.pageError ? "Search interrupted." : search.trim() ? "No matching records." : "No records in this period."}
      summary={row => ledgerSummary(data, metric, row)}
      open={record => open({ id: record.id, date: record.date, metric: record.metric, editing: false })}
      header={<>
        {!topControls && heading}
        {!topControls && controls}
        {result.loading && <Loading label="Loading records…" />}
        <ReadFailure {...result} />
        {data?.notice && <Notice>{data.notice}</Notice>}
      </>} />
    {data && <>
      {visible && choosing && data.canAdd && data.materialMovements && (builtInMaterial ?
        <MaterialMovementSheet label={data.label} day={recordDay} select={movement => create(metric, movement)} close={() => setChoosing(false)} />
        : <Sheet title="Record material movement" close={() => setChoosing(false)}>
          <Button testID="register-receive" label="Received" icon={Plus} onPress={() => create(metric, "Received")} />
          <Button testID="register-consume" label="Consumed" icon={Minus} onPress={() => create(metric, "Consumed")} />
        </Sheet>)}
      {visible && (choosing || chooseDirect) && data.workItems && <OptionSheet name="Choose work item" options={data.workItems}
        context={formatDay(recordDay)} icon={workItemIcon} searchLabel="Search work items"
        select={create} close={() => { setChoosing(false); setDismissed(refresh ?? 0); }}>{chooseDirect && chooseWorkItem === "another" && <SavedFeedback />}</OptionSheet>}
    </>}
  </>;
}

function Entry(props: Props & { entry: RecordingEntry }) {
  const { api, site, today, initialDay, entry, open } = props;
  const { fontScale } = useWindowDimensions();
  const expense = entry.metric === "accounts";
  const builtInMaterial = isBuiltInMaterial(entry.metric);
  const labour = entry.metric === "labour";
  const configuredAttendance = entry.metric === "attendance";
  const workSheet = props.metric === "work-log";
  const diary = entry.metric === "daily-work-notes";
  const issue = entry.metric === "issues";
  const stores = entry.metric === "stores";
  const operation = issue || stores;
  const customActivity = props.metric.startsWith("custom:") && !entry.movement;
  const registerTitle = workSheet ? "Work Sheet" : diary ? "Work Diary" : issue ? "Site Issues" : stores ? "Stores" : undefined;
  const formCloseLabel = workSheet ? "Close work record form" : diary ? "Close diary form" : issue ? "Close issue form" : stores ? "Close usage form" : undefined;
  const labourDetail = labour && !entry.editing;
  const newExpense = expense && !entry.id;
  const header = entry.editing && <EntryTop title={expense ? props.label ?? "Daily Expenses" : labour ? labourTitle(props.label)
    : configuredAttendance ? props.label ?? "Daily Attendance" : registerTitle ?? props.label}
    subtitle={newExpense ? expenseSite(site) : expense || labour || configuredAttendance || builtInMaterial || registerTitle || customActivity ? site.name : undefined}
    closeLabel={builtInMaterial ? "Close movement form" : labour ? "Close labour count form" : configuredAttendance ? "Close attendance form"
      : customActivity ? "Close entry form" : formCloseLabel} close={props.back} />;
  const color = useTheme();
  const formDay = entry.draft?.revision ? entry.draft.baseDate : entry.date ?? initialDay ?? today;
  const entryPath = path(api, site, "/entry", entry.metric, formDay, entry.id);
  const checkDiaryDay = diary && entry.editing && !entry.id && !entry.draft;
  const day = useResource<RecordsDay>(api, checkDiaryDay ? path(api, site, "", entry.metric, formDay) : null, 0, { fresh: true });
  const savedDiary = day.data?.records[0];
  useEffect(() => {
    if (savedDiary) open({ id: savedDiary.id, date: savedDiary.date, metric: savedDiary.metric, editing: false });
  }, [open, savedDiary]);
  const formPath = checkDiaryDay && (!day.data || savedDiary) ? null : entry.editing ? entryPath + "&quantitiesOnly=1" : entryPath;
  const result = useResource<EntryForm>(api, formPath, entry.editing ? 0 : props.refresh, { fresh: entry.editing });
  const message = day.loading || result.loading || savedDiary ? <Loading label="Opening entry…" />
    : day.error ? <Failure message={day.error} retry={day.retry} />
      : result.error ? <Failure message={result.error} retry={result.retry} /> : null;
  if (labourDetail && message) return <Sheet title={labourTitle(props.label)} prominent closeID="record-detail-close"
    close={props.back} visible={!props.suspended}>{message}</Sheet>;
  if (message) return <Page header={header}>{entry.afterSave && <SavedFeedback />}{message}</Page>;
  const form = result.data;
  if (!form) return null;
  if (entry.draft) {
    try { checkEntryDraft(entry.draft, form); }
    catch (error) { return <Page header={header}><Notice>{errorMessage(error)}</Notice></Page>; }
  }
  if (entry.editing && form.canEdit) return <Editor {...props} form={form} />;
  if (labourDetail) {
    const count = form.details.find(({ field }) => field.id === "count");
    const details = form.details.filter(({ field }) => field.id !== "date" && field.id !== "count");
    return <Sheet title={labourTitle(form.label)} closeID="record-detail-close" close={props.back} visible={!props.suspended}
      context={<Copy small tone="muted">{formatDay(form.date)}</Copy>}>
      <Group style={{ borderRadius: 13, paddingHorizontal: 12, paddingTop: 10 }}>
        {count && <View style={[ui.between, { gap: 12, paddingBottom: 10 }]}>
          <FieldLabel>Total labourers</FieldLabel>
          <Text testID="entry-detail-count" selectable style={[font.bold, font.tabular, { color: color.text, fontSize: 26, lineHeight: 32 }]}>
            {formatPeople(count.value)}
          </Text>
        </View>}
        {form.labourZones?.map((zone, index) => <View key={index} style={[ui.rule, ui.between, { borderColor: color.line, paddingVertical: 8, gap: 12 }]}>
          <View style={ui.fill}><Copy>{zone.description}</Copy><Copy small tone="muted">Zone {index + 1}</Copy></View>
          <Copy>{formatPeople(String(zone.count))} {zone.count === 1 ? "person" : "people"}</Copy>
        </View>)}
        {details.map(({ field, value }, index) => <DetailLine key={field.id} label={field.name} value={displayField(field, value)}
          testID={"entry-detail-" + field.id} numeric={field.dataType === "number"} last={index === details.length - 1} />)}
      </Group>
      {form.notice && <Copy small tone="muted">{form.notice}</Copy>}
      {form.canEdit && <Button testID="record-edit" label="Edit entry" onPress={() => open({ ...entry, editing: true, saved: false })} />}
      {entry.saved && <SavedFeedback />}
    </Sheet>;
  }
  const titleField = { accounts: "description", issues: "title", stores: "storeItemId", attendance: "employeeId" }[entry.metric];
  const title = form.details.find(item => item.field.id === titleField);
  const name = title ? displayField(title.field, title.value) : form.label;
  const amount = expense && form.details.find(item => item.field.id === "amount");
  const value = amount && (Number.isFinite(Number(amount.value)) ? expenseMoney.format(Number(amount.value)) : displayField(amount.field, amount.value));
  const material = form.definition.fields.some(field => field.id === "type" && field.options?.some(option => option.id === "Consumed"));
  const customDetails = customActivity && !material;
  const details = expense ? form.details.filter(({ field }) => !["description", "amount", "date"].includes(field.id)) : form.details;
  const detailLines = details.map(({ field, value }, index) => <DetailLine key={field.id} wide={field.multiline} numeric={field.dataType === "number"}
    testID={"entry-detail-" + field.id} label={expense && field.id === "type" ? "Entry type"
      : field.name + (!customDetails && field.unit && !field.name.includes("(" + field.unit + ")") ? " (" + field.unit + ")" : "")}
    value={[displayField(field, value), customDetails && value && field.unit].filter(Boolean).join(" ")}
    last={customDetails && index === details.length - 1} />);
  const actions = !entry.editing && form.canEdit && <>
    <Button testID="record-edit" label={expense ? "Edit expense" : diary ? "Edit note" : issue ? "Update issue" : stores ? "Edit usage" : "Edit record"}
      kind={diary ? "secondary" : "primary"}
      onPress={() => open({ ...entry, editing: true, saved: false })} />
    {entry.saved && (entry.metric === "accounts" || material) &&
      <Button testID="record-add-another" label="Add another" kind="text" subdued onPress={() =>
        open({ metric: entry.metric, date: form.date, editing: true, afterSave: form.id, movement: form.values.type === "Consumed" ? "Consumed" :
          material ? "Received" : undefined })} />}
  </>;
  const pinActions = !diary && fontScale >= 1.5;
  const attachments = <SavedAttachments api={api} attachments={form.attachments} bill={form.attachmentMode === "bill"} diary={diary}
    basePath={path(api, site, "/media", entry.metric, form.date, entry.id)} />;
  return <Page header={header} footer={pinActions && actions && <View style={{ paddingHorizontal: 20, gap: 4 }}>{actions}</View>}
    contentContainerStyle={expense || builtInMaterial || registerTitle || customDetails ? { paddingHorizontal: 20, paddingTop: 18, gap: 13 } : undefined}>
    {entry.saved && <SavedFeedback persistent />}
    {builtInMaterial ? <MaterialDetails form={form} /> : workSheet ? <WorkRecordDetails form={form} site={site} editing={entry.editing} />
      : diary ? <DiaryRecordDetails form={form} action={actions}
        photos={form.attachments.some(item => item.mime === "image/jpeg") ? attachments : undefined} />
        : operation ? <OperationDetails form={form} issue={issue} name={name} /> : <>
      <View style={{ gap: 2 }}>
        <Copy small tone="muted">{formatDay(form.date)}</Copy>
        <Title icon={expense || customDetails ? undefined : trackingRegisterIcon(entry.metric)}>{name}</Title>
      </View>
      {value && <Group style={{ gap: 2, padding: 12, borderRadius: 12 }}>
        <Copy small tone="muted">Amount</Copy>
        <Text testID="entry-detail-amount" style={[font.bold, font.tabular,
          { color: color.text, fontSize: 42, lineHeight: 49, letterSpacing: -1 }]} selectable>{value}</Text>
      </Group>}
      {(!expense || !!details.length) && <Group raised={!expense && !customDetails} style={{ paddingHorizontal: 12, borderRadius: expense || customDetails ? 12 : 18 }}>
        {!expense && !customDetails && <DetailLine label="Date" value={formatDay(form.date)} />}
        {detailLines}
      </Group>}
    </>}
    {!diary && attachments}
    {operation && form.notice && <Group style={{ padding: 12, borderRadius: 13, backgroundColor: color.pale }}>
      <View style={[ui.row, { alignItems: "flex-start" }]}>
        <Lock aria-hidden size={14} color={color.muted} style={{ marginTop: 3 }} />
        <View style={ui.fill}><Copy small tone="muted">{form.notice}</Copy></View>
      </View>
    </Group>}
    {!builtInMaterial && !operation && form.notice && (expense ? <View style={[ui.row, { alignItems: "flex-start" }]}>
      <Lock aria-hidden size={14} color={color.muted} style={{ marginTop: 3 }} />
      <View style={ui.fill}><Copy small tone="muted">{form.notice}</Copy></View>
    </View> : <Copy tone="muted">{form.notice}</Copy>)}
    {!pinActions && !diary && actions}
  </Page>;
}

function expenseSite(site: Site) {
  return [site.companyName, site.name].filter(Boolean).join(" · ");
}

function Editor({ api, site, today, metric, form, entry, onGuard, onSaved, back, store, open, leave }: Props & { form: EntryForm; entry: RecordingEntry }) {
  const color = useTheme();
  const [key] = useState(() => entry.draft?.key ?? randomUUID());
  const [date, setDate] = useState(entry.draft?.date ?? form.date);
  const movement = entry.movement;
  const initialValues = !entry.id && movement &&
    form.definition.fields.find(field => field.id === "type")?.options?.some(option => option.id === movement)
    ? { ...form.values, type: movement } : form.values;
  const [values, setValues] = useState(() => entry.draft?.values ?? initialValues);
  const usesZones = form.labourZones !== undefined;
  const [initialZones] = useState(() => entry.id ? labourZoneDrafts(form.labourZones) :
    [{ ...blankLabourZone, count: entry.draft?.values.count ?? "" }]);
  const [zones, setZones] = useState(entry.draft?.labourZoneDrafts ?? initialZones);
  const zonesDirty = usesZones && JSON.stringify(zones) !== JSON.stringify(initialZones);
  const [attachments, setAttachments] = useState<AttachmentDraft[]>(entry.draft?.attachments ?? form.attachments);
  const [preparing, setPreparing] = useState(false);
  const preparingNow = useRef(false);
  const dirty = zonesDirty || date !== form.date || Object.entries(values).some(([id, value]) => value !== initialValues[id]) ||
    attachments.length !== form.attachments.length || attachments.some((item, index) =>
      item.base64 || item.id !== form.attachments[index]?.id || item.caption !== form.attachments[index]?.caption);
  const snapshot = useMemo<EntryDraft>(() => ({
    kind: "records", key, siteId: site.id, metric: entry.metric, register: metric, label: form.label,
    date, baseDate: entry.draft?.baseDate ?? form.date, id: entry.draft?.id ?? form.id,
    revision: form.revision, version: form.definition.version, template: entryTemplate(form),
    values, attachments: form.attachmentMode ? attachments : undefined, submitted: entry.draft?.submitted,
    ...(usesZones && { labourZoneDrafts: zones, labourZones: entry.draft?.labourZones }),
  }), [attachments, date, entry.draft, entry.metric, form, key, metric, site.id, usesZones, values, zones]);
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
      const labourZones = usesZones && zones.length ? parseLabourZoneDrafts(zones) : undefined;
      const submittedValues = labourZones ? { ...values, count: String(labourZoneTotal(labourZones)) } : values;
      const body: EntrySave = { id: snapshot.id, revision: snapshot.revision, version: snapshot.version, values: submittedValues, labourZones,
        ...(form.attachmentMode ? { attachments } : {}) };
      const submitted = { ...snapshot, values: submittedValues, labourZones };
      const result = await recovery.commit({ ...submitted, submitted: true }, () =>
        recovery.pending || entry.draft ? recoverEntry(api, { ...submitted, submitted: recovery.pending }) : Promise.resolve(undefined),
      () => api.request<SaveResult>(draftEntryPath(api, snapshot, date), { method: "PUT", body }));
      Keyboard.dismiss();
      onGuard(false, false);
      onSaved(result.id, result.date, entry.metric, another);
    });
  }
  const expense = metric === "accounts";
  const newExpense = expense && !entry.id;
  const editExpense = expense && !!entry.id;
  const customActivity = metric.startsWith("custom:") && !material;
  const builtInMaterial = isBuiltInMaterial(entry.metric);
  const consumed = values.type === "Consumed";
  const labour = entry.metric === "labour";
  const configuredAttendance = entry.metric === "attendance";
  const workforce = labour || configuredAttendance;
  const workSheet = metric === "work-log";
  const diary = metric === "daily-work-notes";
  const editDiary = diary && !!entry.id;
  const checkChangedDiaryDay = diary && !entry.id && date !== form.date && !recovery.pending;
  const changedDiaryDay = useResource<RecordsDay>(api,
    checkChangedDiaryDay ? path(api, site, "", metric, date) : null, 0, { fresh: true });
  const existingDiary = changedDiaryDay.data?.records[0];
  const stores = metric === "stores";
  const issue = metric === "issues";
  const operation = stores || issue;
  const registerTitle = workSheet ? "Work Sheet" : diary ? "Work Diary" : stores ? "Stores" : issue ? "Site Issues" : undefined;
  const visible = form.definition.fields.filter(field => !field.showIf || values[field.showIf.id] === field.showIf.value);
  if (expense) visible.sort((a, b) => Number(b.id === "amount") - Number(a.id === "amount"));
  const materialLayout = builtInMaterial ? materialFieldLayout(visible) : undefined;
  const operationFields = operation ? operationFieldOrder(visible, issue) : undefined;
  const localError = !!error?.field && (error.field === "date" || error.field === "attachments" && !!form.attachmentMode ||
    visible.some(field => field.id === error.field));
  const fullWidthDate = expense || customActivity || workforce || builtInMaterial || !!registerTitle;
  const dateInput = <EntryDate inline={diary || !fullWidthDate} fullWidth={fullWidthDate && !diary}
      showLock={editExpense || customActivity || builtInMaterial || !!registerTitle}
      plainLocked={editDiary}
      alignWithPicker={builtInMaterial || operation} day={date} today={today} minimum={form.minimumDay}
      disabled={disabled} editable={form.allowDateChange} select={next => { setDate(next); setError(undefined); }}
      error={error?.field === "date" ? error.message : undefined} />;
  const renderField = (field: Field) => {
    const workQuantity = workSheet && field.id === "work_sheet_quantity";
    return <FieldInput key={field.id} api={api} siteId={site.id} today={today} field={field} value={values[field.id] ?? ""}
      disabled={disabled} prominent={builtInMaterial && field.id === "quantity" || metric === "accounts" && field.id === "amount" ||
        workQuantity || labour && field.id === "count" || customActivity && field.dataType === "number"}
      plainUnit={builtInMaterial && field.id === "quantity" || labour && field.id === "count" || workQuantity || customActivity}
      errorBelow={builtInMaterial || workSheet}
      storeItem={stores && field.id === "storeItemId" ? { date, icon: storeIcon } : undefined}
      usageChoices={stores && field.id === "used"} fullWidthDate={issue && field.id === "targetResolutionDate"}
      finishOnSubmit={builtInMaterial && field.id === "quantity" || workQuantity}
      error={error?.field === field.id ? error.message : undefined} currencyInline={expense && field.id === "amount"}
      multiline={expense && field.id === "description" || workforce && field.id === "notes" ||
        workSheet && field.id === "work_sheet_remarks" ? true : undefined}
      placeholder={issue && field.id === "assignedTo" ? "Select assignee" : issue && field.id === "targetResolutionDate" ? "Select date"
        : expense ? field.id === "description" ? "e.g. Fuel for the site pump" : field.id === "amount" ? "0.00" : undefined
        : diary && field.id === "remarks" && !field.required ? "Add optional remarks"
        : (workforce || builtInMaterial) && field.id === "notes" && !field.required ? "Add a note (optional)" : undefined}
      decimal={material && field.id === "quantity" || form.attachmentMode === "bill" && field.id === "amount" ||
        workQuantity}
      change={value => { setValues(current => ({ ...current, [field.id]: value })); setError(undefined); }} />;
  };
  const fields = <>
    {dateInput}
    {visible.map(renderField)}
    {form.stock && <Copy small tone="muted">Available for this entry · {number.format(form.stock.available)} {form.stock.unit}</Copy>}
  </>;
  const media = form.attachmentMode && <AttachmentEditor api={api} basePath={entry.id ? path(api, site, "/media", entry.metric, form.date, entry.id) : undefined}
    bill={form.attachmentMode === "bill"} required={form.attachmentMode === "bill" && !entry.id} attachments={attachments}
    attachmentRow={newExpense} expenseEdit={editExpense} diaryEdit={editDiary}
    update={items => { setAttachments(items); if (error?.field === "attachments") setError(undefined); }}
    add={source => void attach(source)} disabled={disabled} preparing={preparing}
    error={error?.field === "attachments" ? error.message : undefined} />;
  return <EntryPage fields={materialLayout?.ordered ?? operationFields ?? visible} error={localError ? error : undefined} siteName={site.name} close={back}
    contextTitle={labour ? labourTitle(form.label) : expense || configuredAttendance || builtInMaterial || customActivity ? form.label : registerTitle}
    contextSubtitle={newExpense ? expenseSite(site) : editExpense || workforce || builtInMaterial || registerTitle || customActivity ? site.name : undefined}
    closeLabel={builtInMaterial ? "Close movement form" : labour ? "Close labour count form" : configuredAttendance ? "Close attendance form"
      : workSheet ? "Close work record form" : diary ? "Close diary form" : stores ? "Close usage form" : issue ? "Close issue form"
      : customActivity ? "Close entry form" : undefined}
    heading={builtInMaterial ? entry.id ? "Edit movement" : consumed ? "Record consumption" : "Record receipt"
      : labour ? entry.id ? "Edit labour count" : "Record labour count"
      : configuredAttendance ? entry.id ? "Edit attendance" : "Record attendance"
      : workSheet ? entry.id ? "Edit work record" : "Record work"
      : diary ? entry.id ? "Edit diary note" : "Add diary note"
      : stores ? entry.id ? "Edit usage" : "Record usage"
      : issue ? entry.id ? "Update issue" : "Report issue"
      : expense ? editExpense ? "Edit expense" : "New expense"
      : customActivity ? entry.id ? "Edit record" : "New entry" : form.label}
    footer={<FormActions cancel={diary ? back : undefined}
    save={() => save(false)} saveAnother={repeatable ? () => save(true) : undefined} keepRepeatVisible={builtInMaterial || workSheet}
    label={labour ? "Save labour count" : entry.id ? "Save changes" : builtInMaterial ? consumed ? "Save consumption" : "Save receipt"
      : metric === "accounts" ? "Save expense" : metric === "work-log" ? "Save record"
      : diary ? "Save note" : stores ? "Save usage" : issue ? "Save issue" : "Save entry"}
    busy={saving} disabled={preparing || changedDiaryDay.loading || !!existingDiary} draft={recovery} dirty={dirty} error={error?.message} errorShownAtField={localError} />}>
    {entry.afterSave && <SavedFeedback />}
    {usesZones ? <>
      <Group style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 13 }}>{dateInput}</Group>
      <LabourZonesEditor zones={zones} count={Number(values.count || 0)} disabled={disabled}
        change={next => { setZones(next); setError(undefined); }} />
      {visible.filter(field => field.id !== "count").map(renderField)}
    </> : materialLayout ? <>
      <MaterialFields date={dateInput} layout={materialLayout} render={renderField} stock={consumed ? form.stock : undefined} />
      {media}
    </> : operationFields ? <>
      <OperationFields date={dateInput} fields={operationFields} issue={issue} render={renderField} />
      {media}
    </> : editExpense ? <>
      <Group style={{ gap: 12, padding: 12, borderRadius: 13 }}>
        {visible.filter(field => field.id === "amount").map(renderField)}
        {dateInput}
        {visible.filter(field => field.id !== "amount").map(renderField)}
      </Group>
      {media}
    </> : newExpense ? <View style={{ gap: 14 }}>{fields}{media}</View> : editDiary ? <>
      <Group style={{ gap: 12, padding: 12, borderRadius: 13 }}>
        {dateInput}
        <View style={[ui.rule, { borderColor: color.line }]} />
        {visible.map(renderField)}
      </Group>
      {media}
    </> : diary ? <>
      <Group style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 }}>{dateInput}</Group>
      {existingDiary && <>
        <Notice>A diary note is already saved for this day.</Notice>
        <Button label="View diary entry" onPress={() => leave(() => open({
          id: existingDiary.id, date: existingDiary.date, metric: existingDiary.metric, editing: false,
        }))} />
      </>}
      {visible.map(renderField)}
      {media}
    </> : <>
      {workSheet && <WorkItemCard name={form.label} />}
      <Group raised={!workforce && !registerTitle && !customActivity} style={{ gap: workforce || registerTitle || customActivity ? 12 : 6, padding: 12,
        borderRadius: workforce || registerTitle || customActivity ? 13 : 18 }}>
        {fields}
        {media}
      </Group>
    </>}
  </EntryPage>;
}


function LabourZonesEditor({ zones, count, disabled, change }: {
  zones: LabourZoneDraft[]; count: number; disabled: boolean; change: (next: LabourZoneDraft[]) => void;
}) {
  const color = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < 300;
  const update = (index: number, patch: Partial<LabourZoneDraft>) =>
    change(zones.map((zone, position) => index === position ? { ...zone, ...patch } : zone));
  const inputStyle = [ui.input, { backgroundColor: color.surface, borderColor: color.frame, color: color.text }];
  return <>
    <Group style={{ padding: 12, borderRadius: 13, gap: 6 }}>
      <View style={[ui.wrap, { justifyContent: "space-between" }]}>
        <Title small>Zones</Title>
        <Button testID="labour-add-zone" label="Add zone" icon={Plus} disabled={disabled || zones.length >= labourZoneLimit}
          onPress={() => change([...zones, blankLabourZone])} />
      </View>
      {zones.map((zone, index) => <View key={index} style={[ui.rule, { borderColor: color.line, paddingVertical: 6, gap: 6 }]}>
        <View style={[ui.between, { minHeight: 28 }]}>
          <View style={[ui.row, ui.fill]}><FieldLabel>Zone {index + 1}</FieldLabel>
            {zones.length > 1 && <Button testID={"labour-remove-zone-" + (index + 1)} kind="text" icon={Trash2}
              accessibilityLabel={`Remove zone ${index + 1}`} disabled={disabled}
              onPress={() => change(zones.filter((_, position) => position !== index))} />}
          </View>
          {!stacked && <View style={{ width: 96, alignItems: "center" }}><Copy tone="muted" small>Labourers</Copy></View>}
        </View>
        <View style={{ flexDirection: stacked ? "column" : "row", alignItems: "stretch", gap: 8 }}>
          <TextInput testID={"labour-zone-description-" + (index + 1)} accessibilityLabel={`Zone ${index + 1} description, required`}
            style={[inputStyle, !stacked && ui.fill]} placeholder="Description" placeholderTextColor={color.muted} value={zone.description}
            editable={!disabled} maxLength={labourDescriptionLimit} onChangeText={description => update(index, { description })} />
          <TextInput testID={"labour-zone-count-" + (index + 1)} accessibilityLabel={`Zone ${index + 1} labourers, required`}
            style={[inputStyle, { textAlign: "center", width: stacked ? undefined : 96 }]} placeholder="Labourers"
            placeholderTextColor={color.muted} keyboardType="number-pad" value={zone.count} editable={!disabled}
            onChangeText={value => update(index, { count: value })} />
        </View>
      </View>)}
    </Group>
    <Group style={[ui.between, { padding: 12, borderRadius: 13, gap: 12 }]}>
      <FieldLabel>Total labourers</FieldLabel>
      <Text testID="labour-zone-total" accessibilityLiveRegion="polite" style={[font.semibold, font.tabular, { color: color.text, fontSize: 24 }]}>
        {formatPeople(String(zones.length ? labourZoneTotal(zones) : count))}
      </Text>
    </Group>
  </>;
}
