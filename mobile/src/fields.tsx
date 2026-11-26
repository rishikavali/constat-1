import { useState, type ReactNode } from "react";
import { Keyboard, Platform, Pressable, Text, TextInput, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import type { Field, ReferenceItem } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { DateChoice, formatDay } from "./dates";
import { useEntryField } from "./entry-form";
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
      onPress={() => select(option)} style={({ pressed }) => [{ minHeight: 48, justifyContent: "center", borderBottomWidth: 1,
        paddingVertical: 7, paddingHorizontal: 8, borderColor: color.line,
        backgroundColor: pressed || option.id === selected ? color.pale : color.surface }]}>
      <Text style={[ui.copy, { color: color.text, fontWeight: "600" }]}>{option.label}</Text>
      {!!option.detail && <Copy tone="muted" small>{option.detail}</Copy>}
    </Pressable>)}
  </>;
}

export function OptionSheet({ name, options, selected, select, close, children }: {
  name: string; options: readonly Option[]; selected: string; select: (id: string) => void; close: () => void;
  children?: ReactNode;
}) {
  return <Sheet title={name} close={close} avoidKeyboard>
    {children}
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

export function FieldInput({ api, siteId, field, value, disabled, change, error, multiline, today, decimal, navigationId }: {
  api: MobileApi; siteId: string; field: Field; value: string; disabled: boolean; change: (value: string) => void;
  error?: string; multiline?: boolean; today?: string; decimal?: boolean; navigationId?: string;
}) {
  const [open, setOpen] = useState(false);
  const color = useTheme();
  const title = field.name + (field.unit && !field.name.includes("(" + field.unit + ")") ? " (" + field.unit + ")" : "");
  const [focused, setFocused] = useState(false);
  const disabledInput = disabled || field.locked;
  const navigation = useEntryField(navigationId ?? field.id);
  const multi = multiline ?? field.multiline;
  const textField = !field.options && (field.dataType === "text" || field.dataType === "number");
  const unit = field.dataType === "number" && textField ? field.unit : "";
  const prefix = unit === "₹" ? unit : "";
  const borderColor = error ? color.error : focused ? color.focus : color.frame;
  const keyboardAppearance = color.mode === "dark" ? "dark" : "light";
  const feedback = error && <View accessibilityLiveRegion="polite"><Copy tone="error" small>{error}</Copy></View>;
  const selection = value ? displayField(field, value) : "";
  function select(value: string) { change(value); setOpen(false); }
  let selected = value;
  if (field.dataType === "dropdown" && !field.options) {
    try { const saved = JSON.parse(value); selected = saved?.recordId ?? saved?.choiceId ?? ""; } catch { selected = ""; }
  }
  return <View ref={navigation.anchorRef} collapsable={navigation.anchorRef ? false : undefined} style={ui.stack}>
    <FieldLabel required={field.required}>{unit ? field.name : title}</FieldLabel>
    {textField && feedback}
    {field.dataType === "yes_no" && !field.options ? <View style={ui.row}>
      {["Yes", "No"].map(choice => <Button key={choice} label={choice} accessibilityLabel={field.name + ": " + choice}
        flex ref={choice === (value || "Yes") ? navigation.controlRef : undefined} invalid={!!error}
        selected={value === choice} disabled={disabledInput} onPress={() => change(!field.required && value === choice ? "" : choice)} />)}
    </View> : field.dataType === "dropdown" || field.options ? <>
      <Button testID={"entry-field-" + field.id} label={selection || "Choose " + field.name} disabled={disabledInput} leading
        ref={navigation.controlRef} invalid={!!error} trailingIcon={ChevronDown}
        accessibilityLabel={selection ? title + ", " + selection : title}
        onPress={() => { Keyboard.dismiss(); setOpen(true); }} />
      {open && <Sheet title={field.name} close={() => setOpen(false)} avoidKeyboard>
        {!field.required && <Button label="Clear choice" kind="text" onPress={() => select("")} />}
        {field.options ? <ChoiceList options={field.options} selected={selected} select={item => select(item.id)} />
          : field.sourceMetricId ? <SourceChoices api={api} siteId={siteId} field={field} selected={selected} select={select} />
            : <ChoiceList options={field.choices ?? []} selected={selected} select={item =>
              select(JSON.stringify({ kind: "choice", choiceId: item.id, label: item.label }))} />}
      </Sheet>}
    </> : field.dataType === "date" ? <View style={ui.wrap}>
      <DateChoice testID={"entry-field-" + field.id} day={value} fallback={today ?? new Date().toISOString().slice(0, 10)}
        label={title} select={change} disabled={disabledInput} controlRef={navigation.controlRef} invalid={!!error} />
      {!!value && !field.required && <Button label="Clear date" kind="text" onPress={() => change("")} disabled={disabledInput} />}
    </View> : <View style={unit ? { flexDirection: "row", borderWidth: 1, borderColor, borderRadius: 7, overflow: "hidden",
      backgroundColor: disabledInput ? color.soft : color.surface } : undefined}>
      {!!prefix && <View style={{ minWidth: 36, backgroundColor: color.pale, justifyContent: "center", alignItems: "center" }}>
        <Copy small>{prefix}</Copy>
      </View>}
      <TextInput ref={navigation.controlRef} testID={"entry-field-" + field.id} accessibilityLabel={title + (field.required ? ", required" : "")}
      editable={!disabledInput} value={value} onChangeText={change}
      onFocus={() => { setFocused(true); navigation.onFocus(); }} onBlur={() => { setFocused(false); navigation.onBlur(); }}
      multiline={multi} maxLength={2000}
      keyboardAppearance={navigation.anchorRef ? keyboardAppearance : undefined}
      keyboardType={field.dataType === "number" ? decimal ? "decimal-pad" : Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric" : "default"}
      returnKeyType={multi ? undefined : navigation.returnKeyType}
      submitBehavior={multi ? "newline" : navigation.onSubmitEditing ? "submit" : "blurAndSubmit"}
      onSubmitEditing={multi ? undefined : navigation.onSubmitEditing}
      style={[ui.input, { minHeight: multi ? 70 : 44, textAlignVertical: multi ? "top" : "center", borderColor,
        color: color.text, backgroundColor: disabledInput ? color.soft : color.surface },
      !!unit && { flex: 1, minWidth: 0, borderWidth: 0 }]} />
      {!!unit && !prefix && <View style={{ maxWidth: "40%", justifyContent: "center", backgroundColor: color.pale, paddingHorizontal: 10 }}>
        <Copy small tone="muted">{unit}</Copy>
      </View>}
    </View>}
    {!textField && feedback}
  </View>;
}
