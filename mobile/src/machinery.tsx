import { useMemo, useRef, useState } from "react";
import { Keyboard, Pressable, Text, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import { calculatedDieselAmount, calculatedMeterUsage, recordedDieselAmounts } from "../../shared/machinery-calculations";
import type { AttachmentDraft, DieselPhotoSlot, HistoryRange, MachineChoice, MachineryDay, MachineryForm, MachineryRecord, MachineryRegister, MachinerySave,
  PreviousClosing, Site } from "../shared/contracts";
import { errorMessage, MobileApi, useResource } from "./client";
import { EntryDate, formatDay, HistoryFilter } from "./dates";
import { randomUUID } from "expo-crypto";
import { useDraftSave, useLocalDraft, type FormGuard } from "./draft";
import type { EntryDraft } from "./draft-model";
import { checkEntryDraft, draftEntryPath, draftMeterUnit, entryTemplate, recoverEntry, type SaveResult } from "./draft-recovery";
import type { DraftStorage } from "./draft-storage";
import { EntryControl, EntryPage, EntryTop, SavedFeedback } from "./entry-form";
import { AttachmentEditor, pickAttachment, SavedAttachments, type AttachmentSource } from "./recording-media";
import { displayField, FieldInput } from "./fields";
import { DetailLine, HistoryCount, HistoryPaging, historySubtitle, RegisterHeader, RegisterLedger, RegisterSearch } from "./register";
import { useRegisterHistory } from "./register-history";
import { trackingRegisterIcon } from "./tracking-icons";
import { Button, Copy, Failure, FieldLabel, FormActions, Group, Loading, Notice, Page, ReadFailure, ScreenLayer, SearchInput, Sheet, Title, ui, useTheme } from "./ui";

export type MachineryEntry = { id?: string; date?: string; editing: boolean; justSaved?: boolean; afterSave?: string; draft?: EntryDraft };
type Context = { api: MobileApi; site: Site; register: MachineryRegister; today: string; initialDay?: string };
const quantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0,
  maximumFractionDigits: 2 });
const unitText = (unit: string) => unit === "Hours" ? "h" : unit === "Kilometres" ? "km" : unit;
const measure = (value: number | null, unit: string) =>
  value === null ? "—" : quantity.format(value) + (unit ? " " + unit : "");

function MachinePicker({ machines, selected, select, close }: {
  machines: MachineChoice[]; selected: string; select: (id: string) => void; close: () => void;
}) {
  const color = useTheme();
  const [search, setSearch] = useState("");
  const terms = search.trim().toLowerCase().split(/\s+/);
  const matched = machines.filter(machine => terms.every(term => (machine.name + " " + machine.type).toLowerCase().includes(term)));
  return <Sheet title="Select machine" close={close} avoidKeyboard footer={
    <SearchInput testID="machine-search" label="Search machines by name or type" placeholder="Search name or type" value={search} change={setSearch} floating />
  }>
    {!matched.length && <Copy tone="muted">No matching machines.</Copy>}
    {matched.map(machine => <Pressable key={machine.id} testID={"machine-option-" + machine.id} accessibilityRole="button"
      accessibilityState={{ selected: machine.id === selected }}
      accessibilityLabel={[machine.name, machine.type].filter(Boolean).join(", ")}
      onPress={() => select(machine.id)}
      style={({ pressed }) => [ui.touch, { alignItems: "flex-start", borderColor: color.line,
        backgroundColor: pressed || machine.id === selected ? color.soft : color.surface }]}>
      <Text style={[ui.label, { color: color.text }]}>{machine.name}</Text>
      {!!machine.type && <Copy tone="muted" small>{machine.type}</Copy>}
    </Pressable>)}
  </Sheet>;
}

function PreviousReading({ api, siteId, date, machineId, unit }: {
  api: MobileApi; siteId: string; date: string; machineId: string; unit: string;
}) {
  const path = api.sitePath(siteId, "machinery-usage/previous-closing", date) +
    "&machine=" + encodeURIComponent(machineId) + "&unit=" + encodeURIComponent(unit);
  const result = useResource<PreviousClosing>(api, path);
  if (result.loading) return <Copy small tone="muted">Checking previous closing reading…</Copy>;
  if (result.error) return <View style={ui.wrap}>
    <Copy small tone="muted">Previous reading unavailable.</Copy><Button label="Retry" kind="text" onPress={result.retry} />
  </View>;
  if (!result.data) return <Copy small tone="muted">No earlier closing reading in {unit.toLowerCase()}.</Copy>;
  return <Copy small tone="muted">Previous closing: {measure(result.data.closing, unitText(unit))} on {formatDay(result.data.date)}.</Copy>;
}

function EntryEditor({ api, site, register, today, form, entry, onGuard, onSaved, cancel, store }: Context & {
  form: MachineryForm; entry: MachineryEntry; onGuard: FormGuard; store: DraftStorage;
  onSaved: (id: string, date: string, another: boolean) => void; cancel: () => void;
}) {
  const color = useTheme();
  const [key] = useState(() => entry.draft?.key ?? randomUUID());
  const [date, setDate] = useState(entry.draft?.date ?? form.date);
  const [values, setValues] = useState(entry.draft?.values ?? form.values);
  const [picking, setPicking] = useState(false);
  const [photos, setPhotos] = useState<AttachmentDraft[]>(entry.draft?.attachments ?? form.attachments ?? []);
  const [preparingPhoto, setPreparingPhoto] = useState<DieselPhotoSlot>();
  const pickingPhoto = useRef(false);
  const usage = register === "machinery-usage";
  const machine = form.machines.find(row => row.id === values.machineId);
  const originalMachine = form.record && form.values.machineId === values.machineId ? form.record : undefined;
  const machineName = machine?.name ?? originalMachine?.name;
  const configuredUnit = usage && originalMachine ? form.savedUnit : machine?.meterUnit;
  const meter = form.definition.fields.find(field => field.id === "meterReading")?.unit;
  const defaultMeter = meter?.toLowerCase() === "machine meter" ? "" : meter;
  const unit = usage ? configuredUnit || values.unit || ""
    : originalMachine ? form.savedUnit ?? "" : configuredUnit || defaultMeter || "";
  const photosChanged = photos.some(photo => !!photo.base64) || photos.length !== (form.attachments?.length ?? 0);
  const dirty = photosChanged || date !== form.date || Object.entries(values).some(([key, value]) => value !== form.values[key]);
  const basePath = form.record ? api.sitePath(site.id, "diesel/media", form.date) + "&id=" + encodeURIComponent(form.id) : undefined;
  const snapshot = useMemo<EntryDraft>(() => ({
    kind: register, key, siteId: site.id, metric: usage ? "daily-machinery-usage" : "diesel", register,
    label: usage ? "Machinery Usage" : "Diesel Log", date, baseDate: entry.draft?.baseDate ?? form.date,
    id: entry.draft?.id ?? form.id, revision: form.revision, version: form.definition.version,
    template: entryTemplate(form), machineUnit: draftMeterUnit(form, values), values,
    attachments: form.photoSlots?.length ? [...photos].sort((a, b) => String(a.slot).localeCompare(String(b.slot))) : undefined,
    submitted: entry.draft?.submitted,
  }), [date, entry.draft, form, key, register, site.id, usage, values, photos]);
  const recovery = useLocalDraft(store, snapshot, dirty);
  const submission = useDraftSave(dirty || !!recovery.pending, onGuard, !!preparingPhoto, recovery.actions);
  const { saving, error, setError } = submission;
  const busy = saving || !!recovery.pending || !!preparingPhoto;
  const priceUnchanged = values.litres === form.values.litres && values.costPerLitre === form.values.costPerLitre;
  const litres = Number(values.litres), rate = Number(values.costPerLitre);
  const usageInput = form.usageInput ?? "meter";
  let result = usageInput === "direct" && values.quantity?.trim() ? Number(values.quantity)
    : usage && usageInput === "meter" ? calculatedMeterUsage(values.opening ?? "", values.closing ?? "") : null;
  if (!usage && form.record && priceUnchanged) result = form.record.amount ?? null;
  else if (!usage && values.costPerLitre?.trim() && litres > 0 && rate >= 0) {
    result = form.legacyDiesel ? calculatedDieselAmount(litres, rate)
      : recordedDieselAmounts({ litres: values.litres, costPerLitre: values.costPerLitre }).amount;
  }

  function change(key: string, value: string) {
    setValues(current => ({ ...current, [key]: value }));
    setError(undefined);
  }
  function chooseMachine(id: string) {
    if (id !== values.machineId) {
      setValues(current => usage
        ? { ...current, machineId: id, unit: "", opening: "", closing: "" }
        : { ...current, machineId: id, ...(Object.hasOwn(current, "meterReading") && { meterReading: "" }) });
    }
    setError(undefined);
    setPicking(false);
  }

  function choosePhoto(slot: DieselPhotoSlot, label: string, source: AttachmentSource) {
    if (pickingPhoto.current || busy) return;
    pickingPhoto.current = true;
    setPreparingPhoto(slot);
    setError(undefined);
    void pickAttachment(source, false).then(photo => {
      if (photo) setPhotos(current => [...current.filter(item => item.slot !== slot), { ...photo, slot, caption: label }]);
    }).catch(cause => setError({ message: errorMessage(cause), field: slot })).finally(() => {
      pickingPhoto.current = false;
      setPreparingPhoto(undefined);
    });
  }

  function save(another: boolean) {
    void submission.save(async () => {
      const body: MachinerySave = { id: snapshot.id, revision: snapshot.revision, version: snapshot.version, values,
        ...(photosChanged ? { attachments: snapshot.attachments } : {}) };
      const saved = await recovery.commit({ ...snapshot, submitted: true },
        () => recoverEntry(api, { ...snapshot, submitted: recovery.pending }),
        () => api.request<SaveResult>(draftEntryPath(api, snapshot, date), { method: "PUT", body }));
      Keyboard.dismiss();
      onGuard(false, false);
      onSaved(saved.id, saved.date, another);
    });
  }

  const fields = form.definition.fields.filter(field => !(form.machineField && field.id === "machineId") &&
    !(usage && field.id === "unit"));
  const manualUnit = usage && !originalMachine && !!machine && !configuredUnit;
  const fieldError = error?.field === "unit" && !manualUnit ? "machineId" : error?.field;
  const localError = !!fieldError && (fieldError === "date" || fieldError === "unit" && manualUnit ||
    fieldError === "machineId" && form.machineField || fields.some(field => field.id === fieldError) ||
    form.photoSlots?.some(slot => slot.id === fieldError));
  const hasFeedback = recovery.storageWarning || recovery.pending && !saving || error && !localError;
  return <EntryPage fields={fields} error={localError ? error : undefined} errorField={fieldError} contextTitle={usage ? "Machinery Usage" : "Diesel Log"}
    close={cancel} siteName={site.name} heading={form.record ? usage ? "Edit usage" : "Edit diesel entry" : usage ? "Record usage" : "Record diesel"}
    footer={<FormActions save={() => save(false)} saveAnother={form.record ? undefined : () => save(true)} busy={saving}
    label={form.record ? "Save changes" : usage ? "Save usage" : "Save diesel"}
    disabled={!!preparingPhoto || form.machineField && !form.machines.length && !originalMachine}
    draftSaved={dirty && !recovery.pending && !saving ? recovery.savedLocally : undefined}
    feedback={hasFeedback ? <>
      {recovery.storageWarning && recovery.storageWarning !== error?.message && <Copy tone="error">{recovery.storageWarning}</Copy>}
      {recovery.pending && !saving && <Copy small tone="muted">The last save may have gone through. Tap Save to check and retry.</Copy>}
      {error && !localError && <Copy tone="error">{error.message}</Copy>}
    </> : undefined} />}>
    {entry.afterSave && <SavedFeedback />}
    <Group style={{ gap: 10, padding: 12 }}>
      <EntryDate inline day={date} today={today} minimum={form.minimumDay} disabled={busy} editable={form.allowDateChange}
        select={next => { setDate(next); setError(undefined); }} error={error?.field === "date" ? error.message : undefined} />
      {form.machineField && <EntryControl id="machineId">{({ attachAnchor, attachControl }) => <View ref={attachAnchor} collapsable={false} style={ui.stack}>
        <FieldLabel required>Machine</FieldLabel>
        <Button testID="machine-select" label={machineName ?? "Select machine"} disabled={busy || !form.machines.length || usage && !!form.record}
          ref={attachControl} invalid={fieldError === "machineId"} accessibilityLabel={machineName ? "Machine, " + machineName : "Machine"}
          leading icon={trackingRegisterIcon("machinery")} trailingIcon={ChevronDown}
          onPress={() => { Keyboard.dismiss(); setPicking(true); }} />
        {(machine || originalMachine) && <Copy small tone="muted">
          {[machine?.type || originalMachine?.type, unit].filter(Boolean).join(" · ")}
        </Copy>}
        {!form.machines.length && !originalMachine && <Copy tone="muted">No active machines at this site. Ask your site administrator.</Copy>}
        {fieldError === "machineId" && <Copy small tone="error">{error?.message}</Copy>}
      </View>}</EntryControl>}
      {manualUnit && <EntryControl id="unit">{({ attachAnchor, attachControl }) => <View ref={attachAnchor} collapsable={false} style={ui.stack}>
        <FieldLabel required>Meter unit</FieldLabel>
        <View style={ui.wrap}>{["Hours", "Kilometres"].map(option =>
          <Button key={option} ref={option === (values.unit || "Hours") ? attachControl : undefined} invalid={fieldError === "unit"}
            label={option} selected={values.unit === option} disabled={busy} onPress={() => change("unit", option)} />)}
        </View>
        {fieldError === "unit" && <Copy small tone="error">{error?.message}</Copy>}
      </View>}</EntryControl>}
      {usage && usageInput === "meter" && !!values.machineId && !!unit && <PreviousReading api={api} siteId={site.id} date={date} machineId={values.machineId} unit={unit} />}
      {fields.map(field => {
        const meterField = ["opening", "closing", "meterReading", "quantity"].includes(field.id);
        const shownField = meterField ? { ...field, unit: unitText(unit),
          name: usage && field.id === "opening" ? "Opening meter" : usage && field.id === "closing" ? "Closing meter" : field.name,
          required: usage || field.required } : field;
        return <FieldInput key={field.id} api={api} siteId={site.id} field={shownField} value={values[field.id] ?? ""}
          today={today} disabled={busy} change={value => change(field.id, value)} multiline={["notes", "remarks"].includes(field.id) || field.multiline}
          decimal={meterField || !usage && ["litres", "costPerLitre"].includes(field.id)}
          error={error?.field === field.id ? error.message : undefined} />;
      })}
      <View accessibilityLiveRegion="polite" style={[ui.between, { backgroundColor: color.pale, padding: 10, borderRadius: 7 }]}>
        <Copy>{usage ? "Calculated usage" : "Total amount"}</Copy>
        <Title small numeric>{usage ? usageInput === "none" ? form.record?.status ?? "—" : measure(unit ? result : null, unitText(unit)) : result === null ? "—" : money.format(result)}</Title>
      </View>
      {form.photoSlots?.map(slot => <AttachmentEditor key={slot.id} api={api} basePath={basePath} bill={false}
        slot={slot.id} label={slot.label} required={slot.required} attachments={photos.filter(photo => photo.slot === slot.id)}
        update={items => setPhotos(current => [...current.filter(photo => photo.slot !== slot.id), ...items])}
        add={source => choosePhoto(slot.id, slot.label, source)} disabled={busy} preparing={preparingPhoto === slot.id}
        error={fieldError === slot.id ? error?.message : undefined} />)}
    </Group>
    {picking && <MachinePicker machines={form.machines} selected={values.machineId ?? ""} select={chooseMachine} close={() => setPicking(false)} />}
  </EntryPage>;
}

export function Machinery({ api, site, register, today, initialDay, entry, refresh, open, onGuard, onSaved, back, store }: Context & {
  entry?: MachineryEntry; refresh?: number; open: (entry: MachineryEntry) => void;
  onGuard: FormGuard; store: DraftStorage; onSaved: (id: string, date: string, another: boolean) => void; back: () => void;
}) {
  const [search, setSearch] = useState("");
  return <View style={ui.fill}>
    <ScreenLayer hidden={!!entry?.editing} keepVisible>
      <Register api={api} site={site} register={register} initialDay={initialDay} today={today} visible={!entry} open={open}
        search={search} setSearch={setSearch} refresh={refresh} />
    </ScreenLayer>
    {entry && <EntryView key={String(entry.draft?.key ?? entry.id ?? entry.afterSave) + ":" + String(entry.editing)} api={api} site={site}
      register={register} initialDay={initialDay} today={today} entry={entry} open={open} onGuard={onGuard} onSaved={onSaved} back={back} store={store} />}
  </View>;
}

function Register({ api, site, register, today, initialDay, open, search, setSearch, refresh, visible }: Context & {
  open: (entry: MachineryEntry) => void; search: string; setSearch: (value: string) => void; refresh?: number; visible: boolean;
}) {
  const [range, setRange] = useState<HistoryRange | undefined>(() => initialDay ? { from: initialDay, to: initialDay } : undefined);
  const recordDay = range && range.from === range.to ? range.from : today;
  const result = useRegisterHistory<MachineryRecord, MachineryDay>(api, api.sitePath(site.id, register) + "?view=history",
    range, recordDay, search, refresh, visible);
  const { data, loading } = result;
  const usage = register === "machinery-usage";
  const rows = result.records.map(record => ({
    record, id: record.id, title: record.name, note: record.recordedName ? "Recorded as " + record.recordedName : undefined,
    cells: { date: formatDay(record.date), quantity: measure(record.quantity, record.unit),
      amount: record.amount == null ? "—" : money.format(record.amount) },
  }));
  return <Page search={<RegisterSearch value={search} change={setSearch} label="Search machines" />} pullRefresh={visible ? result : undefined}
    recordAction={visible && data?.canAdd ? { label: usage ? "Record usage" : "Record diesel",
      open: () => open({ date: recordDay, editing: true }) } : undefined}>
    <RegisterHeader title={data?.label ?? (usage ? "Machinery Usage" : "Diesel Log")} metric={register} description={historySubtitle(range)}
      control={<HistoryFilter range={range} today={today} minimum={site.earliestDay} change={setRange} />} />
    {loading && <Loading label="Loading records…" />}
    <ReadFailure {...result} />
    {data && <>
      {data.notice && <Notice>{data.notice}</Notice>}
      {!result.seeking && <>
        <HistoryCount count={rows.length} more={result.more} />
        <RegisterLedger paginated rows={rows} empty={result.pageError ? "Search interrupted." : search.trim() ? "No matching records." : "No records in this period."}
          summary={({ record, note, cells }) => {
            const readings = record.opening && record.closing ? [record.opening + "–" + record.closing, record.unit].filter(Boolean).join(" ") : "";
            return { title: record.name, note, supporting: [cells.date, record.type, usage ? readings : cells.quantity].filter(Boolean).join(" · "),
              icon: trackingRegisterIcon(register),
              value: usage && record.quantity === null ? record.status || "—" : usage ? cells.quantity : cells.amount };
          }}
          onOpen={row => open({ id: row.id, date: row.record.date, editing: false })} />
      </>}
      <HistoryPaging {...result} />
    </>}
  </Page>;
}

function EntryView(props: Context & {
  entry: MachineryEntry; open: (entry: MachineryEntry) => void; onGuard: FormGuard; store: DraftStorage;
  onSaved: (id: string, date: string, another: boolean) => void; back: () => void;
}) {
  const { api, site, register, initialDay, today, entry, open } = props;
  const day = entry.date ?? initialDay ?? today;
  const header = entry.editing && <EntryTop title={register === "diesel" ? "Diesel Log" : "Machinery Usage"} close={props.back} />;
  const path = api.sitePath(site.id, register + "/entry", entry.draft?.revision ? entry.draft.baseDate : day) + (entry.id ? "&id=" + encodeURIComponent(entry.id) : "");
  const { data, loading, error, retry } = useResource<MachineryForm>(api, path, 0, { fresh: entry.editing });
  const message = loading ? <Loading label="Opening entry…" /> : error ? <Failure message={error} retry={retry} /> : null;
  if (message) return entry.editing ? <Page header={header}>{entry.afterSave && <SavedFeedback />}{message}</Page>
    : <Sheet title="Entry details" close={props.back} closeID="record-detail-close">{message}</Sheet>;
  if (!data) return null;
  if (entry.draft) {
    try { checkEntryDraft(entry.draft, data); }
    catch (error) { return <Page header={header}><Notice>{errorMessage(error)}</Notice></Page>; }
  }
  if (entry.editing && data.canEdit) return <EntryEditor {...props} form={data} cancel={props.back} />;
  const record = data.record;
  if (!record) return <Page header={header}><Copy tone="muted">{data.notice ?? "This entry is unavailable."}</Copy></Page>;
  const usage = register === "machinery-usage";
  const detail = <>
      {entry.justSaved && <SavedFeedback />}
      <DetailLine label="Date" value={formatDay(data.date)} />
      {!!record.type && <DetailLine label="Machine type" value={record.type} />}
      {!!record.recordedName && <Copy tone="muted" small>Recorded as {record.recordedName}</Copy>}
      <DetailLine label={usage ? "Usage" : "Diesel filled"} numeric={record.quantity !== null}
        value={record.quantity === null ? record.status ?? "—" : measure(record.quantity, record.unit)} />
      {record.amount != null && <DetailLine label="Total amount" value={money.format(record.amount)} numeric />}
      {data.details.filter(({ field }) => usage || field.id !== "litres").map(({ field, value }) => {
        const name = field.id === "costPerLitre" && field.name === "Cost per litre (₹)" && field.unit.startsWith("₹")
          ? "Cost per litre" : field.name;
        return <DetailLine key={field.id} label={name + (field.unit ? " (" + field.unit + ")" : "")}
          value={displayField(field, value)} numeric={field.dataType === "number"} />;
      })}
      {!!data.attachments?.length && <SavedAttachments api={api} basePath={api.sitePath(site.id, "diesel/media", data.date) +
        "&id=" + encodeURIComponent(record.id)} attachments={data.attachments} />}
      {data.notice && <Copy tone="muted">{data.notice}</Copy>}
  </>;
  if (entry.editing) return <Page header={header}><Title>{record.name}</Title>{detail}</Page>;
  return <Sheet title={record.name} close={props.back} closeID="record-detail-close"
    footer={data.canEdit && <Button testID="record-edit" label="Edit entry" kind="primary" onPress={() => open({ id: record.id, date: data.date, editing: true })} />}>
    {detail}
  </Sheet>;
}
