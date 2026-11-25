import { useState } from "react";
import { Platform, View } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Button, Sheet, ui, useTheme } from "./ui";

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

export function DateChoice({ day, fallback, minimum, maximum, select, disabled, flex, label }: {
  day: string; fallback: string; minimum?: string | null; maximum?: string;
  select: (day: string) => void; disabled?: boolean; flex?: boolean; label?: string;
}) {
  const color = useTheme();
  const [draft, setDraft] = useState<Date | null>(null);
  const bounds = { minimumDate: minimum ? localDate(minimum) : undefined, maximumDate: maximum ? localDate(maximum) : undefined };

  function pickDate() {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({ ...bounds, value: localDate(day || fallback), mode: "date",
        onValueChange: (_event, value) => select(calendarDay(value)) });
    } else {
      setDraft(localDate(day || fallback));
    }
  }

  return <>
    <Button label={day ? formatDay(day) : "Choose date"} accessibilityLabel={(label ?? "Choose date") + (day ? ", " + formatDay(day) : "")}
      onPress={pickDate} flex={flex} disabled={disabled} />
    {draft && <Sheet title="Choose date" close={() => setDraft(null)}>
      <DateTimePicker {...bounds} value={draft} mode="date" display="spinner"
        themeVariant={color.background === "#151515" ? "dark" : "light"}
        onValueChange={(_event, value) => setDraft(value)} />
      <Button label="Use date" kind="primary" onPress={() => { select(calendarDay(draft)); setDraft(null); }} />
    </Sheet>}
  </>;
}

export function DateBar({ day, today, minimum, select, disabled = false }: {
  day: string; today: string; minimum: string | null; select: (day: string) => void; disabled?: boolean;
}) {
  return <View style={[ui.row, { flexWrap: "wrap" }]}>
    <Button label="‹" accessibilityLabel="Previous day" onPress={() => select(shiftDay(day, -1))}
      disabled={disabled || Boolean(minimum && day <= minimum)} />
    <DateChoice day={day} fallback={today} minimum={minimum} maximum={today} select={select} flex disabled={disabled} />
    <Button label="›" accessibilityLabel="Next day" onPress={() => select(shiftDay(day, 1))} disabled={disabled || day >= today} />
    <Button label="Today" onPress={() => select(today)} disabled={disabled || day === today} />
  </View>;
}
