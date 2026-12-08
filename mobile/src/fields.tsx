import { useState, type ReactNode } from "react";
import { Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Check, ChevronDown, ChevronRight, LockKeyhole, type LucideIcon } from "lucide-react-native";
import type { Field, ReferenceItem } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { DateChoice, formatDay } from "./dates";
import { EntryControl } from "./entry-form";
import { RegisterIcon } from "./register";
import { font } from "./typography";
import { Button, Copy, Failure, FieldLabel, Group, Loading, SearchInput, Sheet, ui, useTheme } from "./ui";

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

function ChoiceList({ options, selected, select, search, icon }: {
  options: readonly Option[]; selected: string; select: (option: Option) => void; search: string; icon?: LucideIcon;
}) {
  const color = useTheme();
  const terms = search.trim().toLocaleLowerCase().split(/\s+/);
  const matches = options.filter(option => terms.every(term => (option.label + " " + (option.detail ?? "")).toLocaleLowerCase().includes(term)));
  return <>
    {!matches.length && <Copy tone="muted">No matching choices.</Copy>}
    {matches.map((option, index) => <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected: option.id === selected }}
      onPress={() => select(option)} style={({ pressed }) => [{ minHeight: 56, justifyContent: "center",
        borderBottomWidth: index < matches.length - 1 ? icon ? StyleSheet.hairlineWidth : 1 : 0,
        paddingVertical: 10, paddingHorizontal: 10, borderColor: color.line,
        backgroundColor: pressed || option.id === selected ? color.pale : color.surface }, icon && ui.row]}>
      {icon && <RegisterIcon icon={icon} />}
      <View style={icon && ui.fill}>
        <Text style={[ui.copy, font.semibold, { color: color.text }]}>{option.label}</Text>
        {!!option.detail && <Copy tone="muted" small>{option.detail}</Copy>}
      </View>
      {icon && (option.id === selected ? <Check aria-hidden size={16} color={color.text} />
        : <ChevronRight aria-hidden size={16} color={color.muted} />)}
    </Pressable>)}
  </>;
}

export function OptionSheet({ name, options, context, searchLabel, icon, select, close, children, selected = "", searchID = "work-item-search" }: {
  name: string; options: readonly Option[]; context: string; searchLabel: string; icon: LucideIcon;
  select: (id: string) => void; close: () => void;
  children?: ReactNode; selected?: string; searchID?: string;
}) {
  const [search, setSearch] = useState("");
  return <Sheet title={name} context={<Copy small tone="muted">{context}</Copy>} close={close} avoidKeyboard>
    {children}
    <SearchInput testID={searchID} value={search} change={setSearch} placeholder={searchLabel} opaque />
    <Group style={{ paddingHorizontal: 7, borderRadius: 12 }}>
      <ChoiceList options={options} selected={selected} search={search} icon={icon}
        select={item => { Keyboard.dismiss(); select(item.id); }} />
    </Group>
  </Sheet>;
}

function SourceChoices({ api, siteId, field, selected, select, search }: {
  api: MobileApi; siteId: string; field: Field; selected: string; select: (value: string) => void; search: string;
}) {
  const source = field.sourceMetricId!;
  const result = useResource<ReferenceItem[]>(api, api.references(siteId, source));
  if (result.loading) return <Loading label="Loading choices…" />;
  if (result.error) return <Failure message={result.error} retry={result.retry} />;
  return <ChoiceList options={result.data?.filter(option => option.active) ?? []} selected={selected} search={search} select={item =>
    select(JSON.stringify({ kind: "record", sourceMetricId: source, recordId: item.id, label: item.label }))} />;
}

export function FieldInput({ api, siteId, field, value, disabled, change, error, multiline, today, decimal, navigationId, prominent,
  placeholder, currencyInline, meterStyle, plainUnit, errorBelow, finishOnSubmit, storeItem, usageChoices, fullWidthDate }: {
  api: MobileApi; siteId: string; field: Field; value: string; disabled: boolean; change: (value: string) => void;
  error?: string; multiline?: boolean; today?: string; decimal?: boolean; navigationId?: string; prominent?: boolean;
  placeholder?: string; currencyInline?: boolean; meterStyle?: boolean; plainUnit?: boolean; errorBelow?: boolean; finishOnSubmit?: boolean;
  storeItem?: { date: string; icon: LucideIcon }; usageChoices?: boolean; fullWidthDate?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const color = useTheme();
  const title = field.name + (field.unit && !field.name.includes("(" + field.unit + ")") ? " (" + field.unit + ")" : "");
  const [focused, setFocused] = useState(false);
  const disabledInput = disabled || field.locked;
  const multi = multiline ?? field.multiline;
  const textField = !field.options && (field.dataType === "text" || field.dataType === "number");
  const unit = field.dataType === "number" && textField ? field.unit : "";
  const prefix = unit === "₹" ? unit : "";
  const borderColor = error ? color.error : focused ? color.focus : color.frame;
  const keyboardAppearance = color.mode === "dark" ? "dark" : "light";
  const feedback = error && <View accessibilityLiveRegion="polite"><Copy tone="error" small>{error}</Copy></View>;
  const selection = value ? displayField(field, value) : "";
  const choices = usageChoices ? field.options : undefined;
  function select(value: string) { Keyboard.dismiss(); change(value); setOpen(false); }
  let selected = value;
  if (field.dataType === "dropdown" && !field.options) {
    try { const saved = JSON.parse(value); selected = saved?.recordId ?? saved?.choiceId ?? ""; } catch { selected = ""; }
  }
  return <EntryControl id={navigationId ?? field.id}>{navigation => <View ref={navigation.attachAnchor}
    collapsable={navigation.attachAnchor ? false : undefined} style={ui.stack}>
    <FieldLabel required={field.required}>{prefix ? field.name.replace(/ \(₹\)$/, "") : unit ? field.name : title}</FieldLabel>
    {textField && !errorBelow && feedback}
    {choices?.length ? <View style={ui.row}>
      {choices.map(option => <Button key={option.id} testID={"entry-field-" + field.id + "-" + option.id}
        ref={option === (choices.find(choice => choice.id === value) ?? choices[0]) ? navigation.attachControl : undefined}
        label={option.label} flex invalid={!!error} selected={value === option.id} subdued={value !== option.id}
        attendance={option.id === "Yes" ? "present" : undefined} icon={value === option.id ? Check : undefined}
        disabled={disabledInput} onPress={() => change(option.id)} />)}
    </View> : field.dataType === "yes_no" && !field.options ? <View style={ui.row}>
      {["Yes", "No"].map(choice => <Button key={choice} label={choice} accessibilityLabel={field.name + ": " + choice}
        flex ref={choice === (value || "Yes") ? navigation.attachControl : undefined} invalid={!!error}
        selected={value === choice} disabled={disabledInput} onPress={() => change(!field.required && value === choice ? "" : choice)} />)}
    </View> : field.dataType === "dropdown" || field.options ? <>
      <Button testID={"entry-field-" + field.id} label={selection || placeholder || "Choose " + field.name} disabled={disabledInput} leading
        ref={navigation.attachControl} invalid={!!error} trailingIcon={storeItem && field.locked ? LockKeyhole : ChevronDown}
        accessibilityLabel={selection ? title + ", " + selection : title}
        onPress={() => { Keyboard.dismiss(); setSearch(""); setOpen(true); }} />
      {open && (storeItem && field.options ? <OptionSheet name="Choose store item" options={field.options}
        selected={selected} context={formatDay(storeItem.date)} searchLabel="Search store items" searchID="store-item-search"
        icon={storeItem.icon} select={select} close={() => setOpen(false)}>
        {!field.required && <Button label="Clear choice" kind="text" onPress={() => select("")} />}
      </OptionSheet> : <Sheet title={field.name} close={() => setOpen(false)} avoidKeyboard
        footer={(field.sourceMetricId || (field.options ?? field.choices ?? []).length > 4) &&
          <SearchInput value={search} change={setSearch} placeholder="Search options" floating />}>
        {!field.required && <Button label="Clear choice" kind="text" onPress={() => select("")} />}
        {field.options ? <ChoiceList options={field.options} selected={selected} search={search} select={item => select(item.id)} />
          : field.sourceMetricId ? <SourceChoices api={api} siteId={siteId} field={field} selected={selected} search={search} select={select} />
            : <ChoiceList options={field.choices ?? []} selected={selected} search={search} select={item =>
              select(JSON.stringify({ kind: "choice", choiceId: item.id, label: item.label }))} />}
      </Sheet>)}
    </> : field.dataType === "date" ? <View style={fullWidthDate ? ui.stack : ui.wrap}>
      <DateChoice testID={"entry-field-" + field.id} day={value} fallback={today ?? new Date().toISOString().slice(0, 10)}
        label={title} dayLabel={!value ? placeholder : undefined} select={change} disabled={disabledInput} controlRef={navigation.attachControl}
        invalid={!!error} trailingCalendar={fullWidthDate} />
      {!!value && !field.required && <Button label="Clear date" kind="text" onPress={() => change("")} disabled={disabledInput} />}
    </View> : <View style={unit ? { flexDirection: "row", borderWidth: StyleSheet.hairlineWidth, borderColor, borderRadius: 12, overflow: "hidden",
      backgroundColor: disabledInput ? color.soft : color.surface } : undefined}>
      {!!prefix && (currencyInline ? <Text aria-hidden style={[font.semibold, { alignSelf: "center", paddingLeft: 12,
        fontSize: 25, color: value ? color.text : color.muted }]}>{prefix}</Text>
        : <View style={{ minWidth: 44, backgroundColor: color.pale, justifyContent: "center", alignItems: "center" }}>
          <Copy small>{prefix}</Copy>
        </View>)}
      <TextInput ref={navigation.attachControl} testID={"entry-field-" + field.id} accessibilityLabel={title + (field.required ? ", required" : "")}
      editable={!disabledInput} value={value} onChangeText={change} placeholder={placeholder} placeholderTextColor={color.muted}
      onFocus={() => { setFocused(true); navigation.onFocus(); }} onBlur={() => { setFocused(false); navigation.onBlur(); }}
      multiline={multi} maxLength={2000}
      keyboardAppearance={navigation.attachAnchor ? keyboardAppearance : undefined}
      keyboardType={field.dataType === "number" ? decimal ? "decimal-pad" : Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric" : "default"}
      returnKeyType={multi ? undefined : finishOnSubmit ? "done" : navigation.returnKeyType}
      submitBehavior={multi ? "newline" : finishOnSubmit || !navigation.onSubmitEditing ? "blurAndSubmit" : "submit"}
      onSubmitEditing={multi || finishOnSubmit ? undefined : navigation.onSubmitEditing}
      style={[ui.input, field.dataType === "number" && font.tabular,
        { minHeight: multi ? 76 : 48, paddingVertical: multi ? 7 : 11,
          textAlignVertical: multi ? "top" : "center", borderColor,
          color: color.text, backgroundColor: disabledInput ? color.soft : color.surface },
        prominent && font.semibold, prominent && { fontSize: 25, lineHeight: 32 },
        !!unit && { flex: 1, minWidth: 0, borderWidth: 0 },
        currencyInline && { paddingLeft: 6, paddingVertical: 7 },
        meterStyle && [font.semibold, { fontSize: 19, lineHeight: 24, minHeight: 44, paddingVertical: 8 }]]} />
      {!!unit && !prefix && <View style={{ minWidth: 44, maxWidth: "40%", justifyContent: "center", alignItems: "center",
        backgroundColor: meterStyle || plainUnit ? "transparent" : color.pale, paddingHorizontal: 10 }}>
        <Copy small tone="muted">{unit}</Copy>
      </View>}
    </View>}
    {(!textField || errorBelow) && feedback}
  </View>}</EntryControl>;
}
