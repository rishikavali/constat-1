import { useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { DailyActivity, JournalEntry, Site } from "../shared/contracts";
import type { MobileApi, useResource } from "./client";
import { DateChoice, formatDay } from "./dates";
import { JournalCard } from "./journal";
import { font } from "./typography";
import { Button, Copy, Group, LoadingOutline, Notice, Page, ReadFailure, Title, ui, useTheme } from "./ui";

function ValueRow({ label, value, detail, divided, open }: {
  label: string; value: string; detail?: string; divided?: boolean; open: () => void;
}) {
  const color = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={[label, detail, value].filter(Boolean).join(", ")}
    onPress={open} style={({ pressed }) => [ui.row, divided && ui.rule,
    { borderColor: color.line, backgroundColor: pressed ? color.hover : color.surface, minHeight: 50, paddingVertical: 8, gap: 10 }]}>
    <View style={[ui.fill, { minWidth: 0 }]}>
      <Text style={[ui.copy, font.semibold, { color: color.text }]}>{label}</Text>
      {!!detail && <Copy tone="muted" small>{detail}</Copy>}
    </View>
    <Text style={[ui.copy, font.semibold, font.tabular, { color: color.text, textAlign: "right", flexShrink: 1, maxWidth: "42%" }]}>
      {value}
    </Text>
    <ChevronRight aria-hidden size={16} color={color.text} />
  </Pressable>;
}

function DailySection({ title, children }: { title: string; children: ReactNode }) {
  const color = useTheme();
  return <Group style={{ borderRadius: 12, paddingTop: 11, paddingHorizontal: 13, paddingBottom: 3, gap: 1 }}>
    <Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, lineHeight: 22, color: color.text }]}>{title}</Text>
    {children}
  </Group>;
}

const quantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });

function WorkforceCounts({ workforce }: { workforce: NonNullable<DailyActivity["workforce"]> }) {
  const color = useTheme();
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale >= 1.55 || (width < 360 && fontScale >= 1.3);
  const counts = [
    ...(workforce.attendance === undefined ? [] : [
      { label: "Employees present", value: workforce.attendance?.present },
      { label: "Employees absent", value: workforce.attendance?.absent },
    ]),
    ...(workforce.labour === undefined ? [] : [{ label: "Labourers", value: workforce.labour }]),
  ];
  return <View style={{ flexDirection: stacked ? "column" : "row" }}>
    {counts.map(({ label, value }) => <View key={label} style={[stacked
      ? [ui.between, { flexDirection: "row-reverse" }] : { flex: 1, alignItems: "center" }, {
      minWidth: 0, gap: 3, paddingHorizontal: 4, paddingVertical: stacked ? 4 : 1,
    }]}>
      <Text style={[font.semibold, font.tabular, { fontSize: stacked ? 20 : 24, lineHeight: stacked ? 26 : 30,
        color: value == null ? color.muted : color.text }]}>
        {value == null ? "—" : quantity.format(value)}
      </Text>
      <Text style={[ui.small, { color: color.muted, textAlign: "center", fontSize: 12, lineHeight: 17 }]}>{label}</Text>
    </View>)}
  </View>;
}

export function OnSite({ api, site, today, day, result, selectDay, openAttendance, openLabour, openMachinery, openDiary, openRegisters, startRecord,
  drafts, enabled, quickRecord, canRecordLabour }: {
  api: MobileApi; site: Site; today: string; day: string; selectDay: (day: string) => void; openAttendance: (startRecording: boolean) => void;
  openLabour: () => void; openMachinery: (id?: string) => void; openDiary: (entry: JournalEntry) => void;
  openRegisters: () => void; startRecord: (metric: string) => void; canRecordLabour: boolean;
  drafts?: ReactNode; result: ReturnType<typeof useResource<DailyActivity>>; enabled: boolean; quickRecord?: () => void;
}) {
  const color = useTheme();
  const report = result.data;
  const workforce = report?.workforce;
  const machinery = report?.machinery;
  const markAttendance = !!(workforce?.attendance === null && workforce.attendanceWritable && !site.readOnly);
  const workforceNote = [workforce?.attendance === null && "Attendance not marked.",
    workforce?.labour === null && "No labour count recorded."].filter(Boolean).join(" ");
  const [visibleDiary, setVisibleDiary] = useState<string>();
  const viewport = useRef({ top: 0, height: 0, journal: Infinity });
  const diary = report?.diary?.id ? { ...report.diary, date: day } : undefined;
  const photoKey = diary?.photo ? diary.id + ":" + diary.photo.id : undefined;
  function checkDiary() {
    const { top, height, journal } = viewport.current;
    if (enabled && photoKey && journal < top + height - 24 && journal >= top - 180) setVisibleDiary(photoKey);
  }
  return <Page recordAction={quickRecord && { label: "Quick Record", open: quickRecord, testID: "quick-record", showLabel: true }}
    pullRefresh={{ ...result, enabled }}
    onLayout={event => { viewport.current.height = event.nativeEvent.layout.height; checkDiary(); }}
    onScroll={event => { viewport.current.top = event.nativeEvent.contentOffset.y; checkDiary(); }} scrollEventThrottle={48}
    contentContainerStyle={{ paddingTop: 16, paddingHorizontal: 20, gap: 10 }}>
    <View style={[ui.wrap, { alignItems: "flex-start", justifyContent: "space-between" }]}>
      <View style={{ flexGrow: 1, flexBasis: 155, gap: 2 }}>
        <Title>On site</Title>
        <Copy tone="muted">{formatDay(day)}</Copy>
      </View>
        <DateChoice day={day} fallback={today} maximum={today} minimum={site.earliestDay} select={selectDay}
          dayLabel={day === today ? "Today" : formatDay(day, false)} />
    </View>
    {drafts}
    {site.readOnly && <Notice>Read-only site. Saved records are available.</Notice>}
    {result.loading && <LoadingOutline label="Loading site activity…" />}
    <ReadFailure {...result} />
    {report && <>
      {workforce && <DailySection title="Workforce attendance">
        <View style={{ paddingVertical: 9 }}><WorkforceCounts workforce={workforce} /></View>
        {!!workforceNote && <Copy tone="muted" small>{workforceNote}</Copy>}
        {(workforce.attendance || markAttendance) && <View style={[ui.rule, { borderColor: color.line }]}>
          <Button testID="on-site-attendance" label={markAttendance ? "Mark attendance" : "View attendance"}
            kind="text" leading trailingIcon={ChevronRight}
            onPress={() => openAttendance(markAttendance)} />
        </View>}
        {(workforce.labour != null || (workforce.labour === null && canRecordLabour)) && <View style={[ui.rule, { borderColor: color.line }]}>
          <Button testID="on-site-labour" label={workforce.labour === null ? "Record labour count" : "View labour records"} kind="text" leading
            trailingIcon={ChevronRight} onPress={() => workforce.labour === null ? startRecord("labour") : openLabour()} />
        </View>}
      </DailySection>}
      {machinery && <DailySection title={machinery.label ?? "Machinery Usage"}>
          {machinery.rows.map((row, index) => <ValueRow key={row.id} label={row.name} detail={row.type}
            value={quantity.format(row.quantity) + " " + row.unit}
            divided={index > 0} open={() => openMachinery(row.id)} />)}
          {!machinery.rows.length && <Copy tone="muted" small>
            {machinery.recorded ? "0 machines marked used." : "No machinery usage recorded for this day."}
          </Copy>}
          {(machinery.recorded || (machinery.writable && !site.readOnly)) &&
            <Button testID="on-site-machinery" label={machinery.recorded ? "View usage sheet" : "Record usage"}
              kind="text" leading trailingIcon={ChevronRight}
              onPress={() => machinery.recorded ? openMachinery() : startRecord("daily-machinery-usage")} />}
      </DailySection>}
      {report.diary !== undefined && <View onLayout={event => { viewport.current.journal = event.nativeEvent.layout.y; checkDiary(); }} style={{ gap: 4 }}>
        <DailySection title="Work Diary">
          {diary ? <JournalCard api={api} site={site} entry={diary} today={today} showPhoto={enabled && visibleDiary === photoKey}
            open={() => openDiary(diary)} /> :
            <View style={{ paddingTop: 2 }}>
              <Copy tone="muted" small>No diary entry for this day.</Copy>
              {report.diaryWritable && !site.readOnly && <Button testID="on-site-diary" label="Add diary note"
                kind="text" leading trailingIcon={ChevronRight} onPress={() => startRecord("daily-work-notes")} />}
            </View>}
        </DailySection>
      </View>}
      {!workforce && !machinery && report.diary === undefined && <View style={ui.stack}>
        <Copy tone="muted">No daily activity is available for this site.</Copy>
        <Button testID="on-site-open-registers" label="Open Registers" kind="text" leading
          trailingIcon={ChevronRight} onPress={openRegisters} />
      </View>}
    </>}
  </Page>;
}
