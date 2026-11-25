import { useState } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import type { Field, ReferenceItem } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { DateChoice, formatDay } from "./dates";
import { Button, Copy, Failure, FieldLabel, Loading, SearchInput, Sheet, ui, useTheme } from "./ui";

type Option = NonNullable<Field["options"]>[number];

export function displayField(field: Field, value: string) {
  if (!value) return "—";
  const label = field.options?.find(option => option.id === value)?.label ?? field.valueLabel;
  if (label) return label;
  if (field.dataType === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    try { return formatDay(value); } catch { return value; }
  }
  if (field.dataType !== "dropdown") return value;
  try {
    const saved = JSON.parse(value)?.label;
    return typeof saved === "string" ? saved : value;
  } catch {
    return value;
  }
}

function ChoiceList({ options, selected, select }: {
  options: readonly Option[]; selected: string; select: (option: Option) => void;
}) {
  const color = useTheme();
  const [search, setSearch] = useState("");
  const terms = search.trim().toLocaleLowerCase().split(/\s+/);
  const matches = options.filter(option => terms.every(term => (option.label + " " + (option.detail ?? "")).toLocaleLowerCase().includes(term)));
  return <>
    {options.length > 4 && <SearchInput value={search} change={setSearch} placeholder="Search options" />}
    {!matches.length && <Copy tone="muted">No matching choices.</Copy>}
    {matches.map(option => <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected: option.id === selected }}
      onPress={() => select(option)} style={({ pressed }) => [ui.touch, { alignItems: "flex-start", borderColor: color.line,
        backgroundColor: pressed || option.id === selected ? color.soft : color.surface }]}>
      <Text style={[ui.label, { color: color.text }]}>{option.label}</Text>
      {option.detail && <Copy tone="muted" small>{option.detail}</Copy>}
    </Pressable>)}
  </>;
}

export function OptionSheet({ name, options, selected, select, close }: {
  name: string; options: readonly Option[]; selected: string; select: (id: string) => void; close: () => void;
}) {
  return <Sheet title={name} close={close} avoidKeyboard>
    <ChoiceList options={options} selected={selected} select={item => select(item.id)} />
  </Sheet>;
}

function SourceChoices({ api, siteId, field, selected, select }: {
  api: MobileApi; siteId: string; field: Field; selected: string; select: (value: string) => void;
}) {
  const source = field.sourceMetricId!;
  const result = useResource<ReferenceItem[]>(api, api.references(siteId, source));
  if (result.loading) return <Loading label="Loading choices…" />;
  if (result.error) return <Failure message={result.error} retry={result.retry} />;
  return <ChoiceList options={result.data?.filter(option => option.active) ?? []} selected={selected} select={item =>
    select(JSON.stringify({ kind: "record", sourceMetricId: source, recordId: item.id, label: item.label }))} />;
}

export function FieldInput({ api, siteId, field, value, disabled, change, error, multiline, today }: {
  api: MobileApi; siteId: string; field: Field; value: string; disabled: boolean; change: (value: string) => void;
  error?: string; multiline?: boolean; today?: string;
}) {
  const [open, setOpen] = useState(false);
  const color = useTheme();
  const title = field.name + (field.unit && !field.name.includes("(" + field.unit + ")") ? " (" + field.unit + ")" : "");
  const [focused, setFocused] = useState(false);
  const disabledInput = disabled || field.locked;
  function select(value: string) { change(value); setOpen(false); }
  let selected = value;
  if (field.dataType === "dropdown" && !field.options) {
    try { const saved = JSON.parse(value); selected = saved?.recordId ?? saved?.choiceId ?? ""; } catch { selected = ""; }
  }
  return <View style={ui.stack}>
    <FieldLabel required={field.required}>{title}</FieldLabel>
    {field.dataType === "yes_no" && !field.options ? <View style={ui.wrap}>
      {["Yes", "No"].map(choice => <Button key={choice} label={choice} accessibilityLabel={field.name + ": " + choice}
        selected={value === choice} disabled={disabledInput} onPress={() => change(!field.required && value === choice ? "" : choice)} />)}
    </View> : field.dataType === "dropdown" || field.options ? <>
      <Button testID={"entry-field-" + field.id} label={value ? displayField(field, value) : "Choose " + field.name} disabled={disabledInput} leading
        trailingIcon={ChevronDown} accessibilityLabel={title} onPress={() => setOpen(true)} />
      {open && <Sheet title={field.name} close={() => setOpen(false)} avoidKeyboard>
        {!field.required && <Button label="Clear choice" kind="text" onPress={() => select("")} />}
        {field.options ? <ChoiceList options={field.options} selected={selected} select={item => select(item.id)} />
          : field.sourceMetricId ? <SourceChoices api={api} siteId={siteId} field={field} selected={selected} select={select} />
            : <ChoiceList options={field.choices ?? []} selected={selected} select={item =>
              select(JSON.stringify({ kind: "choice", choiceId: item.id, label: item.label }))} />}
      </Sheet>}
    </> : field.dataType === "date" ? <View style={ui.wrap}>
      <DateChoice testID={"entry-field-" + field.id} day={value} fallback={today ?? new Date().toISOString().slice(0, 10)} label={title} select={change} disabled={disabledInput} />
      {!!value && !field.required && <Button label="Clear date" kind="text" onPress={() => change("")} disabled={disabledInput} />}
    </View> : <TextInput testID={"entry-field-" + field.id} accessibilityLabel={title + (field.required ? ", required" : "")}
      editable={!disabledInput} value={value} onChangeText={change} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      multiline={multiline ?? field.multiline} maxLength={2000}
      keyboardType={field.dataType === "number" ? Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric" : "default"}
      style={[ui.input, { minHeight: (multiline ?? field.multiline) ? 70 : 44, textAlignVertical: (multiline ?? field.multiline) ? "top" : "center",
        borderColor: error ? color.error : focused ? color.focus : color.line, color: color.text, backgroundColor: disabledInput ? color.soft : color.surface }]} />}
    {error && <View accessibilityLiveRegion="polite"><Copy tone="error" small>{error}</Copy></View>}
  </View>;
}
