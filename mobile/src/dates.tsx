import { useState, type ComponentRef, type Ref } from "react";
import { Keyboard, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { CalendarDays, ChevronLeft, ChevronRight, LockKeyhole } from "lucide-react-native";
import type { HistoryRange } from "../shared/contracts";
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

export function DateChoice({ day, fallback, minimum, maximum, select, disabled, flex, label, dayLabel, strip = false, pill, testID = "date-picker", controlRef, invalid, inlinePicker, trailingCalendar, centered }: {
  day: string; fallback: string; minimum?: string | null; maximum?: string;
  select: (day: string) => void; disabled?: boolean; flex?: boolean; label?: string; dayLabel?: string; strip?: boolean; testID?: string;
  controlRef?: Ref<ComponentRef<typeof View>>; invalid?: boolean;
  pill?: boolean; inlinePicker?: boolean; trailingCalendar?: boolean; centered?: boolean;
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

  const picker = draft && <>
    <DateTimePicker {...bounds} value={draft} mode="date" display="spinner"
      themeVariant={color.mode === "dark" ? "dark" : "light"}
      onValueChange={(_event, value) => setDraft(value)} />
    <Button testID="date-accept" label="Use date" kind="primary" onPress={() => { setDraft(null); select(calendarDay(draft)); }} />
  </>;
  return <>
    <Button testID={testID} label={dayLabel ?? (day ? formatDay(day) : "Choose date")}
      accessibilityLabel={(label ?? "Choose date") + (day ? ", " + formatDay(day) : "")}
      ref={controlRef} invalid={invalid} icon={trailingCalendar ? undefined : CalendarDays}
      trailingIcon={trailingCalendar ? CalendarDays : undefined} kind={strip ? "text" : "secondary"}
      pill={pill} leading={!strip && !pill && !centered} compact={strip || pill}
      labelMinWidth={strip && Platform.OS === "ios" ? 88 : undefined} onPress={pickDate} flex={flex} disabled={disabled} />
    {draft && (inlinePicker ? <View>{picker}</View> : <Sheet title="Choose date" close={() => setDraft(null)}>{picker}</Sheet>)}
  </>;
}

export function EntryDate({ day, today, minimum, editable, disabled, select, error, inline, fullWidth, showLock, alignWithPicker, plainLocked }: {
  day: string; today: string; minimum: string | null; editable: boolean; disabled: boolean;
  select: (day: string) => void; error?: string; inline?: boolean; fullWidth?: boolean; showLock?: boolean; alignWithPicker?: boolean;
  plainLocked?: boolean;
}) {
  const color = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const lockedInCard = plainLocked && !editable;
  return <EntryControl id="date">{field => <View ref={field.attachAnchor} collapsable={false} style={ui.stack}>
    <View style={inline && width >= 345 && fontScale <= 1.3 ? ui.between : ui.stack}>
      <FieldLabel required={!lockedInCard}>Date</FieldLabel>
      {editable ? <DateChoice day={day} fallback={today} maximum={today} minimum={minimum} disabled={disabled}
        label="Date" select={select} controlRef={field.attachControl} invalid={!!error} strip={inline} trailingCalendar={fullWidth} />
        : <View ref={field.attachControl} accessible testID={showLock ? "date-locked" : undefined} accessibilityLabel={"Date, " + formatDay(day)}
          style={showLock && (lockedInCard ? [ui.row, { flexShrink: 1, minHeight: 28 }]
            : [alignWithPicker ? ui.touch : ui.input, ui.between, { borderColor: color.line, backgroundColor: color.soft }])}>
          {showLock ? <><View style={lockedInCard ? { flexShrink: 1 } : ui.fill}>{alignWithPicker ? <Text style={[ui.label, { color: color.muted }]}>{formatDay(day)}</Text>
            : <Copy tone="muted">{formatDay(day)}</Copy>}</View>
            <LockKeyhole aria-hidden size={16} color={color.muted} /></> : <Copy tone="muted">{formatDay(day)}</Copy>}
        </View>}
    </View>
    {error && <Copy small tone="error">{error}</Copy>}
  </View>}</EntryControl>;
}

export function DateBar({ day, today, minimum, select, disabled = false, compact, overview }: {
  day: string; today: string; minimum: string | null; select: (day: string) => void; disabled?: boolean; compact?: boolean; overview?: boolean;
}) {
  const color = useTheme();
  const dayLabel = day === today && !overview ? (compact ? "Today · " : Platform.OS === "ios" ? "Today, " : "") + formatDay(day, false) : formatDay(day);
  const kind = compact ? "secondary" : "text";
  const divider = overview && <View style={{ height: 24, width: StyleSheet.hairlineWidth, backgroundColor: color.line }} />;
  const todayButton = <Button testID="date-today" label="Today" kind={overview ? "secondary" : kind} compact={!compact && !overview}
    onPress={() => select(today)} disabled={disabled || day === today} />;
  const controls = <View style={[ui.row, !compact && { gap: 0, borderWidth: StyleSheet.hairlineWidth, borderRadius: overview ? 12 : 14,
    borderColor: color.line, backgroundColor: color.surface }, overview && { flex: 1, minWidth: 0 }]}>
    <Button testID="date-previous" icon={ChevronLeft} kind={kind} accessibilityLabel="Previous day" onPress={() => select(shiftDay(day, -1))}
      disabled={disabled || Boolean(minimum && day <= minimum)} />
    {divider}
    <DateChoice day={day} fallback={today} minimum={minimum} maximum={today} select={select} dayLabel={dayLabel} flex strip={!compact} centered={compact} disabled={disabled} />
    {divider}
    <Button testID="date-next" icon={ChevronRight} kind={kind} accessibilityLabel="Next day" onPress={() => select(shiftDay(day, 1))}
      disabled={disabled || day >= today} />
    {!overview && day !== today && todayButton}
  </View>;
  return overview ? <View style={ui.row}>{controls}{todayButton}</View> : controls;
}


export function HistoryFilter({ range, today, minimum, change }: {
  range?: HistoryRange; today: string; minimum: string | null; change: (range?: HistoryRange) => void;
}) {
  const [pending, setPending] = useState<HistoryRange>();
  const [custom, setCustom] = useState(false);
  const yesterday = shiftDay(today, -1);
  const isToday = range?.from === today && range.to === today;
  const isYesterday = range?.from === yesterday && range.to === yesterday;
  function apply(range?: HistoryRange) {
    setPending(undefined);
    change(range);
  }
  const label = !range ? "All dates" : range.from === range.to ? range.from === today ? "Today" : formatDay(range.from, false) : "Date range";
  return <>
    <Button testID="history-filter" icon={CalendarDays} label={label} compact
      accessibilityLabel={"Filter records, " + label} onPress={() => {
        Keyboard.dismiss();
        setPending(range ?? { from: today, to: today });
        setCustom(!!range && !isToday && !isYesterday);
      }} />
    {pending && <Sheet title="Record dates" close={() => setPending(undefined)}>
      <View style={ui.wrap}>
        <Button testID="history-all-dates" label="All dates" selected={!custom && !range} onPress={() => apply()} />
        <Button testID="history-today" label="Today" selected={!custom && isToday}
          onPress={() => apply({ from: today, to: today })} />
        {(!minimum || yesterday >= minimum) && <Button testID="history-yesterday" label="Yesterday"
          selected={!custom && isYesterday} onPress={() => apply({ from: yesterday, to: yesterday })} />}
        <Button testID="history-custom-range" label="Custom range" selected={custom} onPress={() => setCustom(true)} />
      </View>
      {custom && <>
        <FieldLabel>From</FieldLabel>
        <DateChoice testID="history-date-from" label="From" day={pending.from} fallback={today} minimum={minimum}
          maximum={today} inlinePicker select={from => setPending({ from, to: from > pending.to ? from : pending.to })} />
        <FieldLabel>To</FieldLabel>
        <DateChoice testID="history-date-to" label="To" day={pending.to} fallback={today} minimum={minimum}
          maximum={today} inlinePicker select={to => setPending({ to, from: to < pending.from ? to : pending.from })} />
        <Button testID="history-apply" label="Apply dates" kind="primary" onPress={() => apply(pending)} />
      </>}
    </Sheet>}
  </>;
}
