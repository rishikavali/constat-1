import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { calculatedDieselAmount, calculatedMeterUsage, recordedDieselAmounts } from "../../shared/machinery-calculations";
import type { MachineChoice, MachineryDay, MachineryForm, MachineryRecord, MachineryRegister, MachinerySave,
  PreviousClosing, Site } from "../shared/contracts";
import { errorMessage, MobileApi, RequestError, useResource } from "./client";
import { DateBar, formatDay } from "./dates";
import { displayField, FieldInput } from "./fields";
import { Button, Card, Copy, Failure, Loading, Page, Sheet, Title, ui, useTheme } from "./ui";

export type MachineryEntry = { id?: string; editing: boolean; justSaved?: boolean };
type Context = { api: MobileApi; site: Site; register: MachineryRegister; today: string; day: string };
const quantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0,
  maximumFractionDigits: 2 });
const unitText = (unit: string) => unit === "Hours" ? "h" : unit === "Kilometres" ? "km" : unit;
const measure = (value: number | null, unit: string) =>
  value === null ? "—" : quantity.format(value) + (unit ? " " + unit : "");

function RecordedMachine({ record }: { record: MachineryRecord }) {
  return <View style={{ gap: 2 }}>
    <Title small>{record.name}</Title>
    {!!record.type && <Copy tone="muted" small>{record.type}</Copy>}
    {!!record.recordedName && <Copy tone="muted" small>Recorded as {record.recordedName}</Copy>}
  </View>;
}

function MachinePicker({ machines, selected, select, close }: {
  machines: MachineChoice[]; selected: string; select: (id: string) => void; close: () => void;
}) {
  const color = useTheme();
  const [search, setSearch] = useState("");
  const terms = search.trim().toLowerCase().split(/\s+/);
  const matched = machines.filter(machine => terms.every(term => (machine.name + " " + machine.type).toLowerCase().includes(term)));
  return <Sheet title="Select machine" close={close} avoidKeyboard>
    <TextInput accessibilityLabel="Search machines by name or type" placeholder="Search name or type"
      placeholderTextColor={color.muted} value={search} onChangeText={setSearch} autoCorrect={false}
      style={[ui.input, { color: color.text, borderColor: color.line, backgroundColor: color.surface }]} />
    {!matched.length && <Copy tone="muted">No matching machines.</Copy>}
    {matched.map(machine => <Pressable key={machine.id} accessibilityRole="button"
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

function EntryEditor({ api, site, register, today, form, onGuard, onSaved, cancel }: Context & {
  form: MachineryForm; onGuard: (dirty: boolean, busy: boolean) => void;
  onSaved: (id: string, date: string) => void; cancel: () => void;
}) {
  const color = useTheme();
  const [date, setDate] = useState(form.date);
  const [values, setValues] = useState(form.values);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string }>();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const usage = register === "machinery-usage";
  const machine = form.machines.find(row => row.id === values.machineId);
  const originalMachine = form.record && form.values.machineId === values.machineId ? form.record : undefined;
  const configuredUnit = machine?.meterUnit;
  const meter = form.definition.fields.find(field => field.id === "meterReading")?.unit;
  const defaultMeter = meter?.toLowerCase() === "machine meter" ? "" : meter;
  const unit = usage ? configuredUnit || values.unit || ""
    : originalMachine ? form.savedUnit ?? "" : configuredUnit || defaultMeter || "";
  const dirty = date !== form.date || Object.entries(values).some(([key, value]) => value !== form.values[key]);
  const priceUnchanged = values.litres === form.values.litres && values.costPerLitre === form.values.costPerLitre;
  const litres = Number(values.litres), rate = Number(values.costPerLitre);
  let result = usage ? calculatedMeterUsage(values.opening ?? "", values.closing ?? "") : null;
  if (!usage && form.record && priceUnchanged) result = form.record.amount ?? null;
  else if (!usage && values.costPerLitre?.trim() && litres > 0 && rate >= 0) {
    result = form.legacyDiesel ? calculatedDieselAmount(litres, rate)
      : recordedDieselAmounts({ litres: values.litres, costPerLitre: values.costPerLitre }).amount;
  }

  useEffect(() => { onGuard(dirty, busy); }, [onGuard, dirty, busy]);
  useEffect(() => () => onGuard(false, false), [onGuard]);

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

  async function save() {
    if (submitting.current) return;
    submitting.current = true;
    onGuard(dirty, true);
    setBusy(true);
    setError(undefined);
    try {
      const body: MachinerySave = { id: form.id, revision: form.revision, version: form.definition.version, values };
      const saved = await api.request<{ id: string; date: string }>(api.sitePath(site.id, register + "/entry", date), {
        method: "PUT", body,
      });
      onGuard(false, false);
      onSaved(saved.id, saved.date);
    } catch (cause) {
      setError({ message: errorMessage(cause), field: cause instanceof RequestError ? cause.field : undefined });
      onGuard(dirty, false);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const fields = form.definition.fields.filter(field => !(form.machineField && field.id === "machineId") &&
    !(usage && field.id === "unit"));
  const fieldError = error?.field && ["date", "machineId", "unit", ...fields.map(field => field.id)].includes(error.field);
  return <Page footer={<View style={[ui.row, { backgroundColor: color.surface, borderTopWidth: 1,
    borderTopColor: color.line, padding: 12 }]}>
    <Button label="Cancel" onPress={cancel} disabled={busy} />
    <Button label={busy ? "Saving…" : form.record ? "Save changes" : usage ? "Save usage" : "Save diesel"}
      kind="primary" onPress={() => void save()} disabled={busy || (form.machineField && !form.machines.length && !originalMachine)} flex />
  </View>}>
    <Title>{form.record ? "Edit diesel entry" : usage ? "Record usage" : "Record diesel"}</Title>
    <Card>
      <Copy>Date</Copy>
      {form.allowDateChange ? <DateBar day={date} today={today} minimum={form.minimumDay} disabled={busy}
        select={next => { setDate(next); setError(undefined); }} /> : <Copy tone="muted">{formatDay(date)}</Copy>}
      {error?.field === "date" && <Copy small tone="error">{error.message}</Copy>}
      {form.machineField && <>
        <Copy>Machine *</Copy>
        <Button label={machine?.name ?? originalMachine?.name ?? "Select machine"} disabled={busy || !form.machines.length}
          onPress={() => setPicking(true)} />
        {(machine?.type || originalMachine?.type) ? <Copy small tone="muted">{machine?.type || originalMachine?.type}</Copy> : null}
        {!form.machines.length && !originalMachine && <Copy tone="muted">No active machines at this site. Ask your site administrator.</Copy>}
        {error?.field === "machineId" && <Copy small tone="error">{error.message}</Copy>}
      </>}
      {usage && !!machine && !configuredUnit && <>
        <Copy>Meter unit *</Copy>
        <View style={ui.wrap}>{["Hours", "Kilometres"].map(option =>
          <Button key={option} label={option} selected={values.unit === option} disabled={busy} onPress={() => change("unit", option)} />)}
        </View>
      </>}
      {usage && !!values.machineId && !!unit && <PreviousReading api={api} siteId={site.id} date={date} machineId={values.machineId} unit={unit} />}
      {error?.field === "unit" && <Copy small tone="error">{error.message}</Copy>}
      {fields.map(field => {
        const meterField = ["opening", "closing", "meterReading"].includes(field.id);
        const shownField = meterField ? { ...field, unit: unitText(unit),
          required: usage ? true : field.required } : field;
        return <FieldInput key={field.id} api={api} siteId={site.id} field={shownField} value={values[field.id] ?? ""}
          disabled={busy} change={value => change(field.id, value)} multiline={["notes", "remarks"].includes(field.id)}
          error={error?.field === field.id ? error.message : undefined} />;
      })}
    </Card>
    <Card>
      <View accessibilityLiveRegion="polite" style={ui.between}>
        <Copy>{usage ? "Calculated usage" : "Total amount"}</Copy>
        <Title small>{usage ? measure(unit ? result : null, unitText(unit)) : result === null ? "—" : money.format(result)}</Title>
      </View>
    </Card>
    {error && <View accessibilityLiveRegion="polite"><Copy tone="error">{fieldError ? "Check the highlighted field above." : error.message}</Copy></View>}
    {picking && <MachinePicker machines={form.machines} selected={values.machineId ?? ""} select={chooseMachine} close={() => setPicking(false)} />}
  </Page>;
}

export function Machinery({ api, site, register, today, day, selectDay, entry, open, onGuard, onSaved, back }: Context & {
  selectDay: (day: string) => void; entry?: MachineryEntry; open: (entry: MachineryEntry) => void;
  onGuard: (dirty: boolean, busy: boolean) => void; onSaved: (id: string, date: string) => void; back: () => void;
}) {
  if (entry) return <EntryView key={String(entry.id) + ":" + String(entry.editing)} api={api} site={site}
    register={register} day={day} today={today} entry={entry} open={open} onGuard={onGuard} onSaved={onSaved} back={back} />;
  return <Register api={api} site={site} register={register} day={day} today={today} selectDay={selectDay} open={open} />;
}

function Register({ api, site, register, today, day, selectDay, open }: Context & {
  selectDay: (day: string) => void; open: (entry: MachineryEntry) => void;
}) {
  const color = useTheme();
  const { data, error, loading, retry } = useResource<MachineryDay>(api, api.sitePath(site.id, register, day));
  const usage = register === "machinery-usage";
  return <Page>
    <Title>{data?.label ?? (usage ? "Machinery Usage" : "Diesel Log")}</Title>
    <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} />
    {loading && <Loading label="Loading records…" />}
    {error && <Failure message={error} retry={retry} />}
    {data && <>
      {data.notice && <Copy tone="muted">{data.notice}</Copy>}
      {data.canAdd && <Button label={usage ? "Record usage" : "Record diesel"} kind="primary" onPress={() => open({ editing: true })} />}
      <Card>
        {!data.records.length && <Copy tone="muted">No entries recorded for this day.</Copy>}
        {data.records.map((record, index) => <Pressable key={record.id} accessibilityRole="button"
          accessibilityLabel={"View " + record.name + " entry"}
          style={({ pressed }) => [ui.between, { minHeight: 48, paddingVertical: 8, opacity: pressed ? 0.6 : 1,
            borderColor: color.line, borderTopWidth: index ? 1 : 0 }]}
          onPress={() => open({ id: record.id, editing: false })}>
          <View style={ui.fill}><RecordedMachine record={record} /></View>
          <View style={{ alignItems: "flex-end", flexShrink: 1 }}>
            <Copy>{record.quantity === null ? record.status ?? "—" : measure(record.quantity, record.unit)}</Copy>
            {record.amount != null && <Copy small tone="muted">{money.format(record.amount)}</Copy>}
          </View>
          <Copy tone="muted">›</Copy>
        </Pressable>)}
      </Card>
    </>}
  </Page>;
}

function EntryView(props: Context & {
  entry: MachineryEntry; open: (entry: MachineryEntry) => void; onGuard: (dirty: boolean, busy: boolean) => void;
  onSaved: (id: string, date: string) => void; back: () => void;
}) {
  const { api, site, register, day, entry, open } = props;
  const path = api.sitePath(site.id, register + "/entry", day) + (entry.id ? "&id=" + encodeURIComponent(entry.id) : "");
  const { data, loading, error, retry } = useResource<MachineryForm>(api, path);
  if (loading) return <Loading label="Opening entry…" />;
  if (error) return <Failure message={error} retry={retry} />;
  if (!data) return null;
  if (entry.editing && data.canEdit) return <EntryEditor {...props} form={data} cancel={props.back} />;
  const record = data.record;
  if (!record) return <Page><Copy tone="muted">{data.notice ?? "This entry is unavailable."}</Copy></Page>;
  const usage = register === "machinery-usage";
  return <Page>
    <Title>{usage ? "Machinery usage entry" : "Diesel entry"}</Title>
    <Copy tone="muted">{formatDay(data.date)}</Copy>
    {entry.justSaved && <View accessibilityLiveRegion="polite"><Copy tone="muted">Entry saved.</Copy></View>}
    <Card>
      <RecordedMachine record={record} />
      <Copy>{usage ? "Usage" : "Diesel filled"} · {record.quantity === null ? record.status ?? "—" : measure(record.quantity, record.unit)}</Copy>
      {record.amount != null && <Copy>Total amount · {money.format(record.amount)}</Copy>}
      {data.details.filter(({ field }) => usage || field.id !== "litres").map(({ field, value }) =>
        <View key={field.id} style={ui.stack}>
          <Copy small tone="muted">{field.name}{field.unit ? " (" + field.unit + ")" : ""}</Copy>
          <Copy>{displayField(field, value)}</Copy>
        </View>)}
    </Card>
    {data.notice && <Copy tone="muted">{data.notice}</Copy>}
    {data.canEdit && <Button label="Edit diesel entry" kind="primary" onPress={() => open({ id: record.id, editing: true })} />}
  </Page>;
}
