import { useMemo, useRef, useState } from "react";
import { Keyboard, Pressable, Text, View, useWindowDimensions } from "react-native";
import { Check, ChevronDown, LockKeyhole, Plus } from "lucide-react-native";
import { calculatedDieselAmount, calculatedMeterUsage, meterUsageGap, recordedDieselAmounts } from "../../shared/machinery-calculations";
import type { AttachmentDraft, HistoryRange, MachineChoice, MachineryDay, MachineryForm, MachineryPhotoSlot, MachineryRecord, MachineryRegister, MachinerySave,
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
import { DetailLine, HistoryList, RegisterIcon, RegisterSearch } from "./register";
import { useRegisterHistory } from "./register-history";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { Button, Copy, Failure, FieldLabel, FormActions, Group, Loading, Notice, Page, ReadFailure, ScreenLayer, SearchInput, Sheet, Title, ui, useTheme } from "./ui";

export type MachineryEntry = { id?: string; date?: string; editing: boolean; justSaved?: boolean; afterSave?: string; draft?: EntryDraft };
type Context = { api: MobileApi; site: Site; register: MachineryRegister; today: string; initialDay?: string };
const quantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0,
  maximumFractionDigits: 2 });
const rateMoney = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const registerLabel = (register: MachineryRegister) => register === "machinery-usage" ? "Machinery Usage" : "Diesel Log";
const unitText = (unit: string) => unit === "Hours" ? "h" : unit === "Kilometres" ? "km" : unit;
const measure = (value: number | null, unit: string) =>
  value === null ? "—" : quantity.format(value) + (unit ? " " + unit : "");
const formatReading = (value: string) => Number.isFinite(Number(value)) ? quantity.format(Number(value)) : value;

function MachinePicker({ machines, selected, select, close }: {
  machines: MachineChoice[]; selected: string; select: (id: string) => void; close: () => void;
}) {
  const color = useTheme();
  const [search, setSearch] = useState("");
  const terms = search.trim().toLowerCase().split(/\s+/);
  const matched = machines.filter(machine => terms.every(term => (machine.name + " " + machine.type).toLowerCase().includes(term)));
  return <Sheet title="Select machine" prominent close={close} avoidKeyboard>
    <SearchInput testID="machine-search" label="Search machines by name or type" placeholder="Search name or type" value={search} change={setSearch} opaque />
    {!matched.length && <Copy tone="muted">No matching machines.</Copy>}
    {!!matched.length && <Group style={{ borderRadius: 12, padding: 5 }}>
    {matched.map((machine, index) => <Pressable key={machine.id} testID={"machine-option-" + machine.id} accessibilityRole="button"
      accessibilityState={{ selected: machine.id === selected }}
      accessibilityLabel={[machine.name, machine.type].filter(Boolean).join(", ")}
      onPress={() => { Keyboard.dismiss(); select(machine.id); }}
      style={({ pressed }) => [ui.row, index > 0 && ui.rule, { minHeight: 62, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 9,
        borderColor: color.line, backgroundColor: pressed || machine.id === selected ? color.pale : color.surface }]}>
      <RegisterIcon icon={trackingRegisterIcon("machinery")} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={[ui.label, font.semibold, { color: color.text }]}>{machine.name}</Text>
        {!!machine.type && <Copy tone="muted" small>{machine.type}</Copy>}
      </View>
      {machine.id === selected && <Check aria-hidden size={18} color={color.text} />}
    </Pressable>)}
    </Group>}
  </Sheet>;
}

function PreviousReading({ result, date, unit, useReading, disabled }: {
  result: ReturnType<typeof useResource<PreviousClosing>>; date: string; unit: string;
  useReading: (opening: string) => void; disabled: boolean;
}) {
  const color = useTheme();
  const reading = result.data;
  const caption = result.loading ? "Checking previous closing reading…" : result.error ? "Previous reading unavailable."
    : reading ? "Previous: " + measure(reading.closing, unitText(unit)) + " · " +
      formatDay(reading.date, reading.date.slice(0, 4) !== date.slice(0, 4)) : "No earlier closing reading in " + unit.toLowerCase() + ".";
  return <View style={[ui.wrap, { alignItems: "center", justifyContent: "space-between", columnGap: 8 }]}>
    <Copy small tone="muted">{caption}</Copy>
    {result.error && <Button label="Retry" kind="text" onPress={result.retry} />}
    {reading && <Pressable testID="use-previous-closing" accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
      style={({ pressed }) => ({ minHeight: 44, opacity: disabled || pressed ? 0.55 : 1, justifyContent: "center" })}
      onPress={() => useReading(reading.closingText ?? String(reading.closing))}>
      <Text style={[ui.small, { color: color.muted, textDecorationLine: "underline" }]}>Use previous closing</Text>
    </Pressable>}
  </View>;
}

function MeterAdvisory({ opening, previous }: { opening: string; previous?: PreviousClosing }) {
  if (!previous) return null;
  const gap = meterUsageGap(opening, previous.closing, previous.unit);
  if (!gap) return null;
  return <View testID="meter-usage-advisory" accessibilityLiveRegion="polite">
    <Copy tone="muted">{gap.kind === "unreported" ? `Unreported usage: ${measure(gap.quantity, unitText(previous.unit))}` : "Check meter reading"}</Copy>
  </View>;
}

function EntryEditor({ api, site, register, today, form, entry, onGuard, onSaved, cancel, store }: Context & {
  form: MachineryForm; entry: MachineryEntry; onGuard: FormGuard; store: DraftStorage;
  onSaved: (id: string, date: string, another: boolean) => void; cancel: () => void;
}) {
  const color = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const columns = width / fontScale >= 355;
  const fieldColumn = columns ? { flex: 1, minWidth: 0 } : undefined;
  const columnLayout = columns ? { flexDirection: "row" as const, alignItems: "flex-start" as const, gap: 8 } : { gap: 10 };
  const [key] = useState(() => entry.draft?.key ?? randomUUID());
  const [date, setDate] = useState(entry.draft?.date ?? form.date);
  const [values, setValues] = useState(entry.draft?.values ?? form.values);
  const [picking, setPicking] = useState(false);
  const [photos, setPhotos] = useState<AttachmentDraft[]>(() => {
    const current = form.attachments ?? [];
    const draft = entry.draft?.attachments;
    if (!draft || register !== "machinery-usage") return draft ?? current;
    const savedOpening = current.find(photo => photo.slot === "openingPhoto");
    return savedOpening ? [...draft.filter(photo => photo.slot !== "openingPhoto"), savedOpening] : draft;
  });
  const [preparingPhoto, setPreparingPhoto] = useState<MachineryPhotoSlot>();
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
  const photosChanged = photos.some(photo => !!photo.base64 || !form.attachments?.some(saved => saved.slot === photo.slot && saved.id === photo.id)) ||
    photos.length !== (form.attachments?.length ?? 0);
  const dirty = photosChanged || date !== form.date || Object.entries(values).some(([key, value]) => value !== form.values[key]);
  const basePath = form.record ? api.sitePath(site.id, register + "/media", form.date) + "&id=" + encodeURIComponent(form.id) : undefined;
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
  const previousPath = usage && usageInput === "meter" && values.machineId && unit
    ? api.sitePath(site.id, "machinery-usage/previous-closing", date) + "&machine=" + encodeURIComponent(values.machineId) + "&unit=" + encodeURIComponent(unit) : null;
  const previous = useResource<PreviousClosing>(api, previousPath, 0, { fresh: true });
  let result = usage && usageInput === "meter" ? calculatedMeterUsage(values.opening ?? "", values.closing ?? "") : null;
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
      if (usage) setPhotos([]);
    }
    setError(undefined);
    setPicking(false);
  }

  function choosePhoto(slot: MachineryPhotoSlot, label: string, source: AttachmentSource) {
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
  const calculation = <View accessibilityLiveRegion="polite" style={[ui.between, ui.rule,
    { borderColor: color.line, minHeight: 52, paddingTop: 8 }]}>
    <Copy>{usage ? "Calculated usage" : "Total amount"}</Copy>
    {usage ? <Text testID="calculated-usage" style={[font.bold, font.tabular, { color: color.text, textAlign: "right",
      flexShrink: 1, fontSize: 24, lineHeight: 30 }]}>{measure(unit ? result : null, unitText(unit))}</Text>
      : <Text testID="diesel-total" style={[font.bold, font.tabular, { color: color.text, fontSize: 24, lineHeight: 30 }]}
        >{result === null ? "—" : money.format(result)}</Text>}
  </View>;
  function input(field: MachineryForm["definition"]["fields"][number]) {
    const meterField = ["opening", "closing", "meterReading", "quantity"].includes(field.id);
    const dieselPrice = !usage && ["litres", "costPerLitre"].includes(field.id);
    const shownField = { ...field, ...(meterField && { unit: unitText(unit), required: usage || field.required }),
      name: usage && field.id === "opening" ? "Opening meter" : usage && field.id === "closing" ? "Closing meter"
        : !usage && field.id === "litres" ? field.name.replace(/ \(L\)$/, "")
          : !usage && field.id === "costPerLitre" ? field.name.replace(/ \(₹\)$/, "") : field.name };
    return <FieldInput key={field.id} api={api} siteId={site.id} field={shownField} value={values[field.id] ?? ""}
      today={today} disabled={busy} change={value => change(field.id, value)} multiline={["notes", "remarks"].includes(field.id) || field.multiline}
      decimal={meterField || dieselPrice} meterStyle={usage && usageInput === "meter" && meterField}
      prominent={dieselPrice || !usage && meterField || usageInput === "direct" && meterField} plainUnit
      placeholder={field.id === "notes" && !field.required ? "Optional" : undefined} error={error?.field === field.id ? error.message : undefined} />;
  }
  const measurements = usage ? ["opening", "closing", "quantity"] : ["litres", "costPerLitre"];
  const measurementFields = measurements.flatMap(id => fields.filter(field => field.id === id));
  const otherFields = fields.filter(field => !measurements.includes(field.id));
  function photoEditor(id: MachineryPhotoSlot) {
    const slot = form.photoSlots?.find(item => item.id === id);
    return slot && <AttachmentEditor api={api} basePath={basePath} bill={false}
      slot={slot.id} label={slot.label} required={slot.required} attachments={photos.filter(photo => photo.slot === slot.id)}
      update={items => setPhotos(current => [...current.filter(photo => photo.slot !== slot.id), ...items])}
      add={source => choosePhoto(slot.id, slot.label, source)} disabled={busy} preparing={preparingPhoto === slot.id}
      error={fieldError === slot.id ? error?.message : undefined} />;
  }
  const card = { gap: 10, padding: 13, borderRadius: 12 };
  const headerTitle = registerLabel(register);
  const closeLabel = usage ? "Close usage form" : "Close diesel form";
  return <EntryPage fields={fields} error={localError ? error : undefined} errorField={fieldError}
    close={cancel} siteName={site.name} heading={form.record ? usage ? "Edit usage" : "Edit diesel entry" : usage ? "Record usage" : "Record diesel"}
    contextTitle={headerTitle} contextSubtitle={site.name} closeLabel={closeLabel}
    footer={<FormActions save={() => save(false)} saveAnother={form.record ? undefined : () => save(true)} busy={saving}
    label={form.record ? "Save changes" : usage ? "Save usage" : "Save diesel"}
    disabled={!!preparingPhoto || form.machineField && !form.machines.length && !originalMachine}
    draft={recovery} dirty={dirty} error={error?.message} errorShownAtField={localError} />}>
    {entry.afterSave && <SavedFeedback />}
    <Group style={card}>
      <View style={!usage && form.machineField ? columnLayout : ui.stack}>
      <View style={!usage && form.machineField ? fieldColumn : undefined}>
        <EntryDate fullWidth showLock day={date} today={today} minimum={form.minimumDay} disabled={busy} editable={form.allowDateChange}
          select={next => { if (usage && next !== date) setPhotos([]); setDate(next); setError(undefined); }}
          error={error?.field === "date" ? error.message : undefined} />
      </View>
      {form.machineField && <EntryControl id="machineId">{({ attachAnchor, attachControl }) => <View ref={attachAnchor} collapsable={false}
        style={[ui.stack, !usage && fieldColumn]}>
        <FieldLabel required>Machine</FieldLabel>
        <Button testID="machine-select" label={machineName ?? "Select machine"} disabled={busy || !form.machines.length || usage && !!form.record}
          ref={attachControl} invalid={fieldError === "machineId"} accessibilityLabel={machineName ? "Machine, " + machineName : "Machine"}
          leading trailingIcon={usage && form.record ? LockKeyhole : ChevronDown}
          onPress={() => { Keyboard.dismiss(); setPicking(true); }} />
        {(machine || originalMachine) && <Copy small tone="muted">
          {[machine?.type || originalMachine?.type, unit].filter(Boolean).join(" · ")}
        </Copy>}
        {!form.machines.length && !originalMachine && <Copy tone="muted">No active machines at this site. Ask your site administrator.</Copy>}
        {fieldError === "machineId" && <Copy small tone="error">{error?.message}</Copy>}
      </View>}</EntryControl>}
      </View>
      {manualUnit && <EntryControl id="unit">{({ attachAnchor, attachControl }) => <View ref={attachAnchor} collapsable={false} style={ui.stack}>
        <FieldLabel required>Meter unit</FieldLabel>
        <View style={ui.wrap}>{["Hours", "Kilometres"].map(option =>
          <Button key={option} ref={option === (values.unit || "Hours") ? attachControl : undefined} invalid={fieldError === "unit"}
            label={option} selected={values.unit === option} disabled={busy} onPress={() => change("unit", option)} />)}
        </View>
        {fieldError === "unit" && <Copy small tone="error">{error?.message}</Copy>}
      </View>}</EntryControl>}
    </Group>
    {usage ? <>
      <Group style={card}>
        {usageInput === "direct" && <Title small>Direct entry</Title>}
        {usageInput === "none" && <DetailLine label="Usage status" value={form.record?.status || "—"} last />}
        {measurementFields.map(field => <View key={field.id} style={ui.stack}>
          {input(field)}
          {field.id === "opening" && !!previousPath && <PreviousReading result={previous} date={date} unit={unit}
            useReading={opening => change("opening", opening)} disabled={busy} />}
          {!!values.machineId && field.id === "closing" && photoEditor("closingPhoto")}
        </View>)}
        {usageInput === "meter" && <MeterAdvisory opening={values.opening ?? ""} previous={previous.data} />}
        {usageInput === "meter" && calculation}
      </Group>
      {!!otherFields.length && <Group style={card}>{otherFields.map(input)}</Group>}
    </> : <Group style={card}>
      <View style={measurementFields.length > 1 ? columnLayout : ui.stack}>
        {measurementFields.map(field => <View key={field.id} style={measurementFields.length > 1 ? fieldColumn : undefined}>{input(field)}</View>)}
      </View>
      {calculation}
      {otherFields.map(input)}
    </Group>}
    {!usage && !!form.photoSlots?.length && <View style={ui.stack}>
      <Title small>Photos</Title>
      <View style={form.photoSlots.length > 1 ? columnLayout : ui.stack}>
      {form.photoSlots.map(slot => <View key={slot.id} style={form.photoSlots!.length > 1 ? fieldColumn : undefined}>
        {photoEditor(slot.id)}
      </View>)}
      </View>
    </View>}
    {picking && <MachinePicker machines={form.machines} selected={values.machineId ?? ""} select={chooseMachine} close={() => setPicking(false)} />}
  </EntryPage>;
}

export function Machinery({ api, site, register, today, initialDay, entry, refresh, open, onGuard, onSaved, back, store, authorized, suspended }: Context & {
  entry?: MachineryEntry; refresh?: number; authorized: boolean; suspended?: boolean; open: (entry: MachineryEntry) => void;
  onGuard: FormGuard; store: DraftStorage; onSaved: (id: string, date: string, another: boolean) => void; back: () => void;
}) {
  const [search, setSearch] = useState("");
  return <View style={ui.fill}>
    <ScreenLayer hidden={!!entry?.editing} keepVisible>
      <Register api={api} site={site} register={register} initialDay={initialDay} today={today} authorized={authorized} visible={!entry?.editing && !suspended} open={open}
        search={search} setSearch={setSearch} refresh={refresh} />
    </ScreenLayer>
    {entry && <EntryView key={String(entry.draft?.key ?? entry.id ?? entry.afterSave) + ":" + String(entry.editing)} api={api} site={site}
      register={register} initialDay={initialDay} today={today} entry={entry} open={open} onGuard={onGuard} onSaved={onSaved} back={back} store={store} />}
  </View>;
}

function Register({ api, site, register, today, initialDay, open, search, setSearch, refresh, visible, authorized }: Context & {
  open: (entry: MachineryEntry) => void; search: string; setSearch: (value: string) => void; refresh?: number; visible: boolean; authorized: boolean;
}) {
  const [range, setRange] = useState<HistoryRange | undefined>(() => initialDay ? { from: initialDay, to: initialDay } : undefined);
  const recordDay = range && range.from === range.to ? range.from : today;
  const result = useRegisterHistory<MachineryRecord, MachineryDay>(api, api.sitePath(site.id, register) + "?view=history",
    range, recordDay, search, refresh, authorized, visible);
  const { data, loading } = result;
  const usage = register === "machinery-usage";
  const action = usage ? "Record usage" : "Record diesel";
  const add = () => { Keyboard.dismiss(); open({ date: recordDay, editing: true }); };
  return <HistoryList result={result} visible={visible}
    days={{ date: row => row.date, today }} compactRows
    search={<RegisterSearch value={search} change={setSearch} label="Search machines" inline />}
    top={<View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12, gap: 12 }}>
      <Title>{data?.label ?? registerLabel(register)}</Title>
      <View style={[ui.wrap, { justifyContent: "space-between" }]}>
        <HistoryFilter range={range} today={today} minimum={site.earliestDay} change={setRange} />
        {visible && data?.canAdd && <Button testID="register-add" label={action} icon={Plus} kind="primary" onPress={add} />}
      </View>
    </View>}
    empty={result.pageError ? "Search interrupted." : search.trim() ? "No matching records." : "No records in this period."}
    summary={record => {
      const meter = [record.opening, record.closing].filter((value): value is string => !!value?.trim()).map(formatReading);
      const readings = meter.length ? [meter.join("–"), record.unit].filter(Boolean).join(" ") : "";
      const amount = measure(record.quantity, record.unit);
      return { title: record.name, note: record.recordedName ? "Recorded as " + record.recordedName : undefined,
        supporting: usage && readings ? readings : record.type,
        icon: trackingRegisterIcon(register),
        value: usage ? record.quantity === null ? record.status || "—" : amount : record.amount == null ? "—" : money.format(record.amount),
        valueDetail: !usage && record.quantity !== null ? amount : undefined };
    }}
    open={row => open({ id: row.id, date: row.date, editing: false })}
    header={<>
      {loading && <Loading label="Loading records…" />}
      <ReadFailure {...result} />
      {data?.notice && <Notice>{data.notice}</Notice>}
    </>} />;
}

function EntryView(props: Context & {
  entry: MachineryEntry; open: (entry: MachineryEntry) => void; onGuard: FormGuard; store: DraftStorage;
  onSaved: (id: string, date: string, another: boolean) => void; back: () => void;
}) {
  const { api, site, register, initialDay, today, entry, open } = props;
  const color = useTheme();
  const usage = register === "machinery-usage";
  const title = registerLabel(register);
  const day = entry.date ?? initialDay ?? today;
  const header = entry.editing && <EntryTop title={title} subtitle={site.name}
    close={props.back} closeLabel={usage ? "Close usage form" : "Close diesel form"} />;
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
  if (!record) {
    const notice = <Copy tone="muted">{data.notice ?? "This entry is unavailable."}</Copy>;
    return entry.editing ? <Page header={header}>{notice}</Page>
      : <Sheet title="Entry details" closeID="record-detail-close" close={props.back}>{notice}</Sheet>;
  }
  const detailFields = data.details.filter(({ field }) => usage ? field.id !== "method" || data.usageInput === "direct" : field.id !== "litres");
  const cost = detailFields.find(field => field.field.id === "costPerLitre");
  const details = !usage && cost ? [cost, ...detailFields.filter(field => field !== cost)] : detailFields;
  const detail = <>
      {entry.justSaved && <SavedFeedback />}
      <Group style={{ paddingHorizontal: 12, paddingTop: 10, borderRadius: 12 }}>
        <View style={{ paddingBottom: 8, gap: 2 }}>
          <Copy small tone="muted">{usage ? "Total usage" : "Diesel filled"}</Copy>
          <View style={[ui.wrap, { alignItems: "baseline" }]}>
            <Text testID="machinery-detail-quantity" style={[font.bold, font.tabular,
              { fontSize: record.quantity === null ? 23 : 34, lineHeight: 40, color: color.text }]}>
              {record.quantity === null ? record.status ?? "—" : quantity.format(record.quantity)}
            </Text>
            {record.quantity !== null && !!record.unit && <Copy tone="muted">{record.unit}</Copy>}
          </View>
        </View>
        {usage && !!record.type && <DetailLine label="Machine type" value={record.type} last={!details.length && !record.recordedName} />}
        {!!record.recordedName && <DetailLine label="Recorded as" value={record.recordedName} />}
        {details.map(({ field, value }, index) => {
          const meter = ["opening", "closing", "meterReading"].includes(field.id);
          const label = field.id === "opening" ? "Opening meter" : field.id === "closing" ? "Closing meter"
            : field.id === "costPerLitre" ? field.name.replace(/ \(₹\)$/, "") : field.name;
          const displayed = field.id === "costPerLitre" && field.unit.startsWith("₹") && Number.isFinite(Number(value))
            ? rateMoney.format(Number(value)) + field.unit.slice(1) : meter ? [formatReading(value), field.unit].filter(Boolean).join(" ")
              : [displayField(field, value), field.unit].filter(Boolean).join(" ");
          return <View key={field.id}>
            <DetailLine label={label} value={displayed} numeric={field.dataType === "number"} testID={"machinery-detail-" + field.id}
              last={index === details.length - 1 && !(cost === details[index] && record.amount != null)} />
            {cost === details[index] && record.amount != null && <DetailLine label="Total amount" numeric
              testID="machinery-detail-amount" value={money.format(record.amount)} last={index === details.length - 1} />}
          </View>;
        })}
        {!cost && record.amount != null && <DetailLine label="Total amount" numeric value={money.format(record.amount)} last />}
      </Group>
      {usage && <MeterAdvisory opening={record.opening ?? ""} previous={data.previousClosing} />}
      {!!data.attachments?.length && <SavedAttachments slottedPhotos api={api} basePath={api.sitePath(site.id, register + "/media", data.date) +
        "&id=" + encodeURIComponent(record.id)} attachments={data.attachments} />}
      {data.notice && <Copy tone="muted">{data.notice}</Copy>}
  </>;
  if (entry.editing) return <Page header={header}><Title>{record.name}</Title><Copy tone="muted">{formatDay(data.date)}</Copy>{detail}</Page>;
  return <Sheet title={record.name} close={props.back} closeID="record-detail-close"
    context={<Copy small tone="muted">{title} · {formatDay(data.date)}</Copy>}
    footer={data.canEdit && <Button testID="record-edit" label="Edit entry" kind="primary" onPress={() => open({ id: record.id, date: data.date, editing: true })} />}>
    {detail}
  </Sheet>;
}
