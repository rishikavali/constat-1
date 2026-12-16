import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { ChevronRight, NotebookPen, Truck, Users, type LucideIcon } from "lucide-react-native";
import type { DailyActivity, JournalEntry, Site } from "../shared/contracts";
import type { MobileApi, useResource } from "./client";
import { DateBar } from "./dates";
import { DiaryPreview } from "./work-diary";
import { font } from "./typography";
import { Button, Copy, Group, LoadingOutline, Notice, Page, ReadFailure, Title, ui, useTheme } from "./ui";

function ValueRow({ label, value, detail, divided, open }: {
  label: string; value: string; detail?: string; divided?: boolean; open: () => void;
}) {
  const color = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={[label, detail, value].filter(Boolean).join(", ")}
    onPress={open} style={({ pressed }) => [ui.row, divided && ui.rule,
    { borderColor: color.line, backgroundColor: pressed ? color.hover : color.surface, minHeight: 44, paddingVertical: 5, gap: 10 }]}>
    <View style={[ui.fill, { minWidth: 0 }]}>
      <Text style={[ui.copy, font.semibold, { color: color.text }]}>{label}</Text>
      {!!detail && <Copy tone="muted" small>{detail}</Copy>}
    </View>
    <Text style={[ui.copy, font.semibold, font.tabular, { color: color.text, textAlign: "right", flexShrink: 1, maxWidth: "42%" }]}>
      {value}
    </Text>
  </Pressable>;
}

function DailySection({ title, icon: Icon, action, children }: { title: string; icon: LucideIcon; action?: ReactNode; children: ReactNode }) {
  const color = useTheme();
  return <Group style={{ borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, gap: 5 }}>
    <View style={[ui.wrap, { justifyContent: "space-between" }]}>
      <View style={[ui.row, { gap: 8, flexGrow: 1, flexBasis: 148, minWidth: 0 }]}>
        <Icon aria-hidden size={18} color={color.text} />
        <Text accessibilityRole="header" style={[ui.label, ui.fill, font.semibold, { fontSize: 16, color: color.text }]}>{title}</Text>
      </View>
      {action}
    </View>
    {children}
  </Group>;
}

const quantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });

function WorkforceCounts({ workforce, openLabour }: { workforce: NonNullable<DailyActivity["workforce"]>; openLabour: () => void }) {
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
    {counts.map(({ label, value }, index) => {
      const link = label === "Labourers" && value != null;
      const Cell = link ? Pressable : View;
      return <Cell key={label} accessible accessibilityLabel={`${label}, ${value == null ? "not recorded" : quantity.format(value)}`}
        {...(link && { accessibilityRole: "button" as const, onPress: openLabour, testID: "on-site-labour-total" })} style={[stacked
      ? [ui.between, { flexDirection: "row-reverse" }] : { flex: 1, alignItems: "center" }, {
      minWidth: 0, gap: 3, paddingHorizontal: 4, paddingVertical: 4,
      ...(!stacked && index > 0 ? { borderLeftWidth: StyleSheet.hairlineWidth, borderColor: color.line } : {}),
    }]}>
      <View style={[ui.row, { gap: 3 }]}>
        <Text style={[font.semibold, font.tabular, { fontSize: stacked ? 20 : 24, lineHeight: stacked ? 26 : 30,
          color: value == null ? color.muted : color.text }]}>{value == null ? "—" : quantity.format(value)}</Text>
        {link && <ChevronRight aria-hidden size={13} color={color.muted} />}
      </View>
      <Text style={[ui.small, { color: color.muted, textAlign: "center", fontSize: 11, lineHeight: 15 }]}>{label}</Text>
    </Cell>})}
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
  const showAttendance = !!workforce?.attendance || markAttendance;
  const showLabour = workforce?.labour != null || (workforce?.labour === null && canRecordLabour);
  const diary = report?.diary?.id ? { ...report.diary, date: day } : undefined;
  return <Page recordAction={quickRecord && { label: "Quick Record", open: quickRecord, testID: "quick-record", showLabel: true }}
    pullRefresh={{ ...result, enabled }}
    contentContainerStyle={{ paddingTop: 14, paddingHorizontal: 20, gap: 13 }}>
    <Title>On site</Title>
    <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} overview />
    {drafts}
    {site.readOnly && <Notice>Read-only site. Saved records are available.</Notice>}
    {result.loading && <LoadingOutline label="Loading site activity…" />}
    <ReadFailure {...result} />
    {report && <>
      {workforce && <DailySection title="Workforce attendance" icon={Users}>
        <WorkforceCounts workforce={workforce} openLabour={openLabour} />
        {(showAttendance || showLabour) && <View style={[ui.wrap, ui.rule, { borderColor: color.line, paddingTop: 2, columnGap: 8, rowGap: 0 }]}>
          {showAttendance && <View style={styles.workforceAction}>
            <Button testID="on-site-attendance" label={markAttendance ? "Mark attendance" : "View attendance"}
              kind="text" compact smallLabel leading trailingIcon={ChevronRight} onPress={() => openAttendance(markAttendance)} />
          </View>}
          {showLabour && <View style={styles.workforceAction}>
            <Button testID="on-site-labour" label={workforce.labour === null ? "Record labour count" : "View labour count"}
              kind="text" compact smallLabel leading trailingIcon={ChevronRight} onPress={() => workforce.labour === null ? startRecord("labour") : openLabour()} />
          </View>}
        </View>}
      </DailySection>}
      {machinery && <DailySection title={machinery.label ?? "Machinery Usage"} icon={Truck} action={machinery.recorded &&
        <Button testID="on-site-machinery" label={machinery.rows.length > 2 ? `View all ${machinery.rows.length}` : "View sheet"}
          accessibilityLabel={machinery.rows.length > 2 ? `View all ${machinery.rows.length} machines` : "View usage sheet"}
          kind="text" compact smallLabel trailingIcon={ChevronRight} onPress={() => openMachinery()} />}>
          {machinery.rows.slice(0, 2).map((row, index) => <ValueRow key={row.id} label={row.name} detail={row.type}
            value={quantity.format(row.quantity) + " " + row.unit}
            divided={index > 0} open={() => openMachinery(row.id)} />)}
          {!machinery.rows.length && <Copy tone="muted" small>
            {machinery.recorded ? "0 machines marked used." : "No machinery usage recorded for this day."}
          </Copy>}
          {!machinery.recorded && machinery.writable && !site.readOnly &&
            <Button testID="on-site-machinery" label="Record usage" kind="text" compact smallLabel leading trailingIcon={ChevronRight}
              onPress={() => startRecord("daily-machinery-usage")} />}
      </DailySection>}
      {report.diary !== undefined && <DailySection title="Work Diary" icon={NotebookPen}>
          {diary ? <DiaryPreview api={api} site={site} entry={diary} enabled={enabled}
            open={() => openDiary(diary)} /> :
            <View style={{ paddingTop: 2 }}>
              <Copy tone="muted" small>No diary entry for this day.</Copy>
              {report.diaryWritable && !site.readOnly && <Button testID="on-site-diary" label="Add diary note"
                kind="text" compact smallLabel leading trailingIcon={ChevronRight} onPress={() => startRecord("daily-work-notes")} />}
            </View>}
        </DailySection>}
      {!workforce && !machinery && report.diary === undefined && <View style={ui.stack}>
        <Copy tone="muted">No daily activity is available for this site.</Copy>
        <Button testID="on-site-open-registers" label="Open Registers" kind="text" leading
          trailingIcon={ChevronRight} onPress={openRegisters} />
      </View>}
    </>}
  </Page>;
}

const styles = StyleSheet.create({
  workforceAction: { flexGrow: 1, flexBasis: 124, minWidth: 0 },
});
