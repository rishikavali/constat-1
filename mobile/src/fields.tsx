import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import type { Field, ReferenceItem } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { Button, Copy, Failure, Loading, Sheet, ui, useTheme } from "./ui";

export function displayField(field: Field, value: string) {
  if (!value) return "—";
  if (field.dataType !== "dropdown") return value;
  try {
    const label = JSON.parse(value)?.label;
    return typeof label === "string" ? label : value;
  } catch {
    return value;
  }
}

function SourceChoices({ api, siteId, field, select }: {
  api: MobileApi; siteId: string; field: Field; select: (value: string) => void;
}) {
  const source = field.sourceMetricId!;
  const result = useResource<ReferenceItem[]>(api, api.references(siteId, source));
  if (result.loading) return <Loading label="Loading choices…" />;
  if (result.error) return <Failure message={result.error} retry={result.retry} />;
  const choices = result.data?.filter(item => item.active) ?? [];
  return choices.length ? <>{choices.map(item =>
    <Button key={item.id} label={item.label} onPress={() => select(JSON.stringify({
      kind: "record", sourceMetricId: source, recordId: item.id, label: item.label,
    }))} />)}</> : <Copy tone="muted">No available choices.</Copy>;
}

export function FieldInput({ api, siteId, field, value, disabled, change, error, multiline }: {
  api: MobileApi; siteId: string; field: Field; value: string; disabled: boolean; change: (value: string) => void;
  error?: string; multiline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const color = useTheme();
  const title = field.name + (field.unit && !field.name.includes("(" + field.unit + ")") ? " (" + field.unit + ")" : "") +
    (field.required ? " *" : "");
  function select(value: string) { change(value); setOpen(false); }
  return <View style={ui.stack}>
    <Text style={[ui.label, { color: color.text }]}>{title}</Text>
    {field.dataType === "yes_no" ? <View style={ui.wrap}>
      {["Yes", "No"].map(choice => <Button key={choice} label={choice} accessibilityLabel={field.name + ": " + choice}
        selected={value === choice} disabled={disabled} onPress={() => change(value === choice ? "" : choice)} />)}
    </View> : field.dataType === "dropdown" ? <>
      <Button label={value ? displayField(field, value) : "Choose " + field.name} disabled={disabled} onPress={() => setOpen(true)} />
      {open && <Sheet title={field.name} close={() => setOpen(false)}>
        <Button label="Clear choice" kind="text" onPress={() => select("")} />
        {field.sourceMetricId ? <SourceChoices api={api} siteId={siteId} field={field} select={select} />
          : field.choices?.map(choice => <Button key={choice.id} label={choice.label}
            onPress={() => select(JSON.stringify({ kind: "choice", choiceId: choice.id, label: choice.label }))} />)}
      </Sheet>}
    </> : <TextInput accessibilityLabel={title} editable={!disabled} value={value} onChangeText={change} multiline={multiline}
      keyboardType={field.dataType === "number" ? "decimal-pad" : "default"}
      placeholder={field.dataType === "date" ? "YYYY-MM-DD" : undefined} placeholderTextColor={color.muted}
      style={[ui.input, { borderColor: color.line, color: color.text, backgroundColor: disabled ? color.soft : color.surface }]} />}
    {error && <View accessibilityLiveRegion="polite"><Copy tone="error" small>{error}</Copy></View>}
  </View>;
}
