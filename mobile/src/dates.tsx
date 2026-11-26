import { useState, type ComponentRef, type Ref } from "react";
import { Keyboard, Platform, View, useWindowDimensions } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react-native";
import { useEntryField } from "./entry-form";
import { Button, Copy, FieldLabel, Sheet, ui, useTheme } from "./ui";

export function formatDay(day: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(day + "T12:00:00Z"));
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

export function DateChoice({ day, fallback, minimum, maximum, select, disabled, flex, label, compact, testID = "date-picker", controlRef, invalid }: {
  day: string; fallback: string; minimum?: string | null; maximum?: string;
  select: (day: string) => void; disabled?: boolean; flex?: boolean; label?: string; compact?: boolean; testID?: string;
  controlRef?: Ref<ComponentRef<typeof View>>; invalid?: boolean;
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
    <Button testID={testID} label={day ? formatDay(day) : "Choose date"} accessibilityLabel={(label ?? "Choose date") + (day ? ", " + formatDay(day) : "")}
      ref={controlRef} invalid={invalid} icon={CalendarDays} leading compact={compact} onPress={pickDate} flex={flex} disabled={disabled} />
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
  const field = useEntryField("date");
  return <View ref={field.anchorRef} collapsable={false} style={ui.stack}>
    <FieldLabel required>Date</FieldLabel>
    {editable ? <DateChoice day={day} fallback={today} maximum={today} minimum={minimum} disabled={disabled}
      label="Date" select={select} controlRef={field.controlRef} invalid={!!error} />
      : <View ref={field.controlRef} accessible accessibilityLabel={"Date, " + formatDay(day)}>
        <Copy tone="muted">{formatDay(day)}</Copy>
      </View>}
    {error && <Copy small tone="error">{error}</Copy>}
  </View>;
}

export function DateBar({ day, today, minimum, select, disabled = false }: {
  day: string; today: string; minimum: string | null; select: (day: string) => void; disabled?: boolean;
}) {
  const compact = useWindowDimensions().width < 360;
  return <View style={[ui.row, compact && { gap: 5 }]}>
    <Button testID="date-previous" icon={ChevronLeft} accessibilityLabel="Previous day" onPress={() => select(shiftDay(day, -1))}
      disabled={disabled || Boolean(minimum && day <= minimum)} />
    <DateChoice day={day} fallback={today} minimum={minimum} maximum={today} select={select} flex compact={compact} disabled={disabled} />
    <Button testID="date-next" icon={ChevronRight} accessibilityLabel="Next day" onPress={() => select(shiftDay(day, 1))} disabled={disabled || day >= today} />
    <Button testID="date-today" label="Today" compact={compact} onPress={() => select(today)} disabled={disabled || day === today} />
  </View>;
}
