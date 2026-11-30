import { useCallback, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import type { DailyActivity, JournalEntry, Site } from "../shared/contracts";
import { MobileApi, RequestError, useResource } from "./client";
import { DateChoice, formatDay, formatLongDay } from "./dates";
import { JournalCard } from "./journal";
import { trackingGroupIcon, trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { Button, Copy, Failure, Group, Loading, Notice, Page, Title, ui, useTheme } from "./ui";

function ValueRow({ label, value, detail, icon: Icon, divided, open }: {
  label: string; value: string; detail?: string; icon: LucideIcon; divided?: boolean; open: () => void;
}) {
  const color = useTheme();
  return <Pressable accessibilityRole="button" onPress={open} style={({ pressed }) => [ui.row, divided && ui.rule,
    { borderColor: color.line, backgroundColor: pressed ? color.hover : color.surface, minHeight: 53, padding: 10, gap: 11 }]}>
    <Icon size={24} color={color.text} />
    <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
      <Text style={[ui.copy, font.semibold, { color: color.text }]}>{label}</Text>
      {!!detail && <Copy tone="muted" small>{detail}</Copy>}
    </View>
    <Text style={[ui.copy, font.semibold, font.tabular, { color: color.text, textAlign: "right", flexShrink: 1, maxWidth: "42%" }]}>
      {value}
    </Text>
  </Pressable>;
}

function DailySection({ title, group, children }: { title: string; group?: string; children: ReactNode }) {
  return <View style={{ gap: 6 }}><Title small icon={group ? trackingGroupIcon(group) : undefined}>{title}</Title>{children}</View>;
}

const quantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });

function WorkforceCounts({ workforce }: { workforce: NonNullable<DailyActivity["workforce"]> }) {
  const color = useTheme();
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale >= 1.55 || (width < 360 && fontScale >= 1.3);
  const counts = [
    ...(workforce.attendance === undefined ? [] : [
      { label: "Present", value: workforce.attendance?.present },
      { label: "Absent", value: workforce.attendance?.absent },
    ]),
    ...(workforce.labour === undefined ? [] : [{ label: "Labourers", value: workforce.labour }]),
  ];
  return <View style={{ flexDirection: stacked ? "column" : "row" }}>
    {counts.map(({ label, value }, index) => <View key={label} style={[stacked
      ? [ui.between, { flexDirection: "row-reverse" }] : { flex: 1, alignItems: "center" }, {
      minWidth: 0, gap: 3, paddingHorizontal: 4, paddingVertical: stacked ? 4 : 1,
      borderLeftWidth: !stacked && index ? 1 : 0, borderColor: color.line,
    }]}>
      <Text style={[font.semibold, font.tabular, { fontSize: stacked ? 19 : 25, lineHeight: stacked ? 24 : 32,
        color: value == null ? color.muted : color.text }]}>
        {value == null ? "—" : quantity.format(value)}
      </Text>
      <Text style={[ui.small, { color: color.muted, textAlign: "center" }]}>{label}</Text>
    </View>)}
  </View>;
}

export function OnSite({ api, site, today, day, refresh, selectDay, openAttendance, openMachinery, openRecord, openJournal, openDiary, startRecord,
  drafts, enabled, siteUnavailable }: {
  api: MobileApi; site: Site; today: string; day: string; selectDay: (day: string) => void; openAttendance: (startRecording: boolean) => void;
  openMachinery: (id?: string) => void; openRecord: (metric: string, workItem?: { id: string; label: string }) => void;
  openJournal: () => void; openDiary: (entry: JournalEntry) => void; startRecord: (metric: string) => void;
  drafts?: ReactNode; refresh?: number; enabled: boolean; siteUnavailable: () => void;
}) {
  const color = useTheme();
  const onError = useCallback((error: unknown) => {
    if (error instanceof RequestError && error.code === "site_unavailable") siteUnavailable();
  }, [siteUnavailable]);
  const result = useResource<DailyActivity>(api, api.sitePath(site.id, "on-site", day), refresh, { enabled, onError });
  const report = result.data;
  const workforce = report?.workforce;
  const markAttendance = !!(workforce?.attendance === null && workforce.attendanceWritable && !site.readOnly);
  const [visibleDiary, setVisibleDiary] = useState<string>();
  const viewport = useRef({ top: 0, height: 0, journal: Infinity });
  const diary = report?.diary?.id ? { ...report.diary, date: day } : undefined;
  const photoKey = diary?.photo ? diary.id + ":" + diary.photo.id : undefined;
  function checkDiary() {
    const { top, height, journal } = viewport.current;
    if (enabled && photoKey && journal < top + height - 24 && journal >= top - 180) setVisibleDiary(photoKey);
  }
  return <Page onLayout={event => { viewport.current.height = event.nativeEvent.layout.height; checkDiary(); }}
    onScroll={event => { viewport.current.top = event.nativeEvent.contentOffset.y; checkDiary(); }} scrollEventThrottle={48}
    contentContainerStyle={{ gap: 12 }}>
    <View style={{ gap: 2 }}>
      <View style={ui.between}>
        <View style={ui.fill}><Title>On site</Title></View>
        <DateChoice day={day} fallback={today} maximum={today} minimum={site.earliestDay} select={selectDay}
          pill dayLabel={day === today ? "Today" : formatDay(day, false)} />
      </View>
      <Copy tone="muted" small>{formatLongDay(day)}</Copy>
    </View>
    {drafts}
    {site.readOnly && <Notice>Read-only site. Saved records are available.</Notice>}
    {result.loading && <Loading label="Loading site activity…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {report && <>
      {workforce && <Group style={{ padding: 12, paddingBottom: 2, gap: 8 }}>
        <Title small icon={trackingGroupIcon("Attendance")}>Workforce</Title>
        <WorkforceCounts workforce={workforce} />
        {workforce.attendance !== undefined && <View style={[ui.rule, { borderColor: color.line }]}>
          <Button testID="on-site-attendance" label={markAttendance ? "Mark attendance" : "View attendance"}
            icon={trackingRegisterIcon("attendance")} kind="text" leading trailingIcon={ChevronRight}
            onPress={() => openAttendance(markAttendance)} />
        </View>}
        {workforce.attendance === undefined && workforce.labour !== undefined && <View style={[ui.rule, { borderColor: color.line }]}>
          <Button label="View labour records" icon={trackingRegisterIcon("labour")} kind="text" leading
            trailingIcon={ChevronRight} onPress={() => openRecord("labour")} />
        </View>}
      </Group>}
      {report.work && <DailySection title="Work executed" group="Daily Work">
        <Group>
          {report.work.map((row, index) => <ValueRow key={row.id} label={row.label} detail="Work Sheet"
            value={quantity.format(row.quantity) + " " + row.unit} icon={trackingRegisterIcon("work-log")}
            divided={index > 0} open={() => openRecord("work-log", row.itemId ? { id: row.itemId, label: row.label } : undefined)} />)}
          {!report.work.length && <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
            <Copy tone="muted" small>No work quantities recorded for this day.</Copy>
            <Button label={report.workWritable ? "Record work" : "Open Work Sheet"} icon={trackingRegisterIcon("work-log")}
              kind="text" leading trailingIcon={ChevronRight}
              onPress={() => report.workWritable ? startRecord("work-log") : openRecord("work-log")} />
          </View>}
        </Group>
      </DailySection>}
      {report.machinery && <DailySection title={report.machinery.label ?? "Machinery Usage"} group="Machinery">
        <Group>
          {report.machinery.rows.map((row, index) => <ValueRow key={row.id} label={row.name} detail={row.type}
            value={quantity.format(row.quantity) + " " + row.unit} icon={trackingRegisterIcon("daily-machinery-usage")}
            divided={index > 0} open={() => openMachinery(row.id)} />)}
          {!report.machinery.rows.length && <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
            <Copy tone="muted" small>{report.machinery.recorded ? "0 machines marked used." : "No machinery usage recorded for this day."}</Copy>
            <Button label={!report.machinery.recorded && report.machinery.writable ? "Record usage" : "View usage sheet"}
              icon={trackingRegisterIcon("daily-machinery-usage")} kind="text" leading trailingIcon={ChevronRight}
              onPress={() => !report.machinery?.recorded && report.machinery?.writable ? startRecord("daily-machinery-usage") : openMachinery()} />
          </View>}
        </Group>
      </DailySection>}
      {report.diary !== undefined && <View onLayout={event => { viewport.current.journal = event.nativeEvent.layout.y; checkDiary(); }} style={{ gap: 4 }}>
        <Pressable testID="open-site-journal" accessibilityRole="button" accessibilityLabel="Open site journal" onPress={openJournal}
          style={({ pressed }) => [ui.between, { minHeight: 44, borderRadius: 10, backgroundColor: pressed ? color.hover : undefined }]}>
          <View style={ui.fill}><Title small icon={trackingRegisterIcon("daily-work-notes")}>Site journal</Title></View>
          <ChevronRight size={16} color={color.muted} />
        </Pressable>
        {diary ? <JournalCard api={api} site={site} entry={diary} today={today} showPhoto={enabled && visibleDiary === photoKey}
          open={() => openDiary(diary)} /> :
          <Group style={{ paddingHorizontal: 12, paddingTop: 10 }}>
            <Copy tone="muted" small>No diary entry for this day.</Copy>
            <Button label={report.diaryWritable ? "Add diary note" : "Open diary"} icon={trackingRegisterIcon("daily-work-notes")}
              kind="text" leading trailingIcon={ChevronRight}
              onPress={() => report.diaryWritable ? startRecord("daily-work-notes") : openRecord("daily-work-notes")} />
          </Group>}
      </View>}
      {!!report.recordingLinks?.length && <DailySection title="Site records">
        <Group style={{ paddingHorizontal: 12 }}>
          {report.recordingLinks.map((link, index) => <View key={link.id} style={[index > 0 && ui.rule, { borderColor: color.line }]}>
            <Button label={link.label} icon={trackingRegisterIcon(link.id)} kind="text" leading
              trailingIcon={ChevronRight} onPress={() => openRecord(link.id)} />
          </View>)}
        </Group>
      </DailySection>}
      {!workforce && !report.work && !report.machinery && report.diary === undefined && !report.recordingLinks?.length &&
        <Copy tone="muted">No daily activity sections are available for this site.</Copy>}
    </>}
  </Page>;
}
