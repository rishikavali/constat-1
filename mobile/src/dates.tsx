import { useState, type ComponentRef, type Ref } from "react";
import { Keyboard, Platform, View } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react-native";
import { EntryControl } from "./entry-form";
import { Button, Copy, FieldLabel, Sheet, ui, useTheme } from "./ui";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDay(day: string, includeYear = true) {
  const date = new Date(day + "T12:00:00Z");
  if (Number.isNaN(date.getTime())) return day;
  const label = date.getUTCDate() + " " + months[date.getUTCMonth()];
  return includeYear ? label + " " + date.getUTCFullYear() : label;
}

export function formatLongDay(day: string) {
  const date = new Date(day + "T12:00:00Z");
  return Number.isNaN(date.getTime()) ? day : date.toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
  });
}

export function shiftDay(day: string, offset: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function localDate(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date, 12);
}

function calendarDay(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, index) =>
    String(part).padStart(index === 0 ? 4 : 2, "0")).join("-");
}

export function DateChoice({ day, fallback, minimum, maximum, select, disabled, flex, label, dayLabel, strip = false, pill, testID = "date-picker", controlRef, invalid }: {
  day: string; fallback: string; minimum?: string | null; maximum?: string;
  select: (day: string) => void; disabled?: boolean; flex?: boolean; label?: string; dayLabel?: string; strip?: boolean; testID?: string;
  controlRef?: Ref<ComponentRef<typeof View>>; invalid?: boolean;
  pill?: boolean;
}) {
  const color = useTheme();
  const [draft, setDraft] = useState<Date | null>(null);
  const bounds = { minimumDate: minimum ? localDate(minimum) : undefined, maximumDate: maximum ? localDate(maximum) : undefined };

  function pickDate() {
    Keyboard.dismiss();
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({ ...bounds, value: localDate(day || fallback), mode: "date",
        onValueChange: (_event, value) => select(calendarDay(value)) });
    } else {
      setDraft(localDate(day || fallback));
    }
  }

  return <>
    <Button testID={testID} label={dayLabel ?? (day ? formatDay(day) : "Choose date")}
      accessibilityLabel={(label ?? "Choose date") + (day ? ", " + formatDay(day) : "")}
      ref={controlRef} invalid={invalid} icon={CalendarDays} kind={strip ? "text" : "secondary"}
      pill={pill} leading={!strip && !pill} compact={strip || pill}
      labelMinWidth={strip && Platform.OS === "ios" ? 88 : undefined} onPress={pickDate} flex={flex} disabled={disabled} />
    {draft && <Sheet title="Choose date" close={() => setDraft(null)}>
      <DateTimePicker {...bounds} value={draft} mode="date" display="spinner"
        themeVariant={color.mode === "dark" ? "dark" : "light"}
        onValueChange={(_event, value) => setDraft(value)} />
      <Button testID="date-accept" label="Use date" kind="primary" onPress={() => { setDraft(null); select(calendarDay(draft)); }} />
    </Sheet>}
  </>;
}

export function EntryDate({ day, today, minimum, editable, disabled, select, error }: {
  day: string; today: string; minimum: string | null; editable: boolean; disabled: boolean;
  select: (day: string) => void; error?: string;
}) {
  return <EntryControl id="date">{field => <View ref={field.attachAnchor} collapsable={false} style={ui.stack}>
    <FieldLabel required>Date</FieldLabel>
    {editable ? <DateChoice day={day} fallback={today} maximum={today} minimum={minimum} disabled={disabled}
      label="Date" select={select} controlRef={field.attachControl} invalid={!!error} />
      : <View ref={field.attachControl} accessible accessibilityLabel={"Date, " + formatDay(day)}>
        <Copy tone="muted">{formatDay(day)}</Copy>
      </View>}
    {error && <Copy small tone="error">{error}</Copy>}
  </View>}</EntryControl>;
}

export function DateBar({ day, today, minimum, select, disabled = false }: {
  day: string; today: string; minimum: string | null; select: (day: string) => void; disabled?: boolean;
}) {
  const color = useTheme();
  const dayLabel = day === today ? (Platform.OS === "ios" ? "Today, " : "") + formatDay(day, false) : formatDay(day);
  return <View style={[ui.row, { gap: 0, borderWidth: 1, borderRadius: 14, borderColor: color.line, backgroundColor: color.surface }]}>
    <Button testID="date-previous" icon={ChevronLeft} kind="text" accessibilityLabel="Previous day" onPress={() => select(shiftDay(day, -1))}
      disabled={disabled || Boolean(minimum && day <= minimum)} />
    <DateChoice day={day} fallback={today} minimum={minimum} maximum={today} select={select} dayLabel={dayLabel} flex strip disabled={disabled} />
    <Button testID="date-next" icon={ChevronRight} kind="text" accessibilityLabel="Next day" onPress={() => select(shiftDay(day, 1))}
      disabled={disabled || day >= today} />
    {day !== today && <Button testID="date-today" label="Today" kind="text" compact onPress={() => select(today)} disabled={disabled} />}
  </View>;
}
