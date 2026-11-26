import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { DailyActivity, Site } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { DateBar, formatDay } from "./dates";
import { WorkspaceFootnote } from "./register";
import { Button, Card, Copy, Failure, Loading, Notice, Page, Title, ui, useTheme } from "./ui";

function ValueRow({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  const color = useTheme();
  return <View style={[ui.between, { borderBottomColor: color.frame, borderBottomWidth: 1, paddingVertical: 7 }]}>
    <View style={{ flex: 1, gap: 2 }}>
      <Copy>{label}</Copy>{detail && <Copy tone="muted" small>{detail}</Copy>}
    </View>
    <Text style={[ui.label, {
      color: color.text, textAlign: "right", fontVariant: ["tabular-nums"], flexShrink: 1, fontSize: 14,
    }]}>{value}</Text>
  </View>;
}

function DailySection({ title, children, compact = false }: { title: string; children: ReactNode; compact?: boolean }) {
  const color = useTheme();
  return <View style={{ borderTopColor: color.frame, borderTopWidth: compact ? 0 : 1, paddingTop: compact ? 2 : 12, gap: 6 }}>
    <Title small>{title}</Title>
    {children}
  </View>;
}

function RecordLink({ label, onPress, arrow }: { label: string; onPress: () => void; arrow?: boolean }) {
  return <View style={{ alignSelf: "flex-start" }}>
    <Button label={label} kind="text" leading trailingIcon={arrow ? ChevronRight : undefined} onPress={onPress} />
  </View>;
}

const quantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });

export function OnSite({ api, site, today, day, selectDay, openAttendance, openMachinery, openRecord, drafts }: {
  api: MobileApi; site: Site; today: string; day: string; selectDay: (day: string) => void; openAttendance: () => void;
  openMachinery: () => void;
  openRecord: (metric: string) => void; drafts?: ReactNode;
}) {
  const result = useResource<DailyActivity>(api, api.sitePath(site.id, "on-site", day));
  const report = result.data;
  const workforce = report?.workforce;
  return <Page pale contentContainerStyle={{ paddingTop: 22 }}>
    {drafts}
    <Card style={{ padding: 10, gap: 10 }}>
      <Title>On site</Title>
      <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} />
      {site.readOnly && <Notice>Read-only site. Saved records are available.</Notice>}
      {result.loading && <Loading label="Loading site activity…" />}
      {result.error && <Failure message={result.error} retry={result.retry} />}
      {report && <>
        {workforce && <DailySection title="Workforce">
          <View>
            {workforce.attendance !== undefined && <>
              <ValueRow label="Employees present" value={workforce.attendance?.present ?? "—"} />
              <ValueRow label="Employees absent" value={workforce.attendance?.absent ?? "—"} />
            </>}
            {workforce.labour !== undefined && <ValueRow label="Labourers" value={workforce.labour ?? "—"} />}
          </View>
          {workforce.attendance !== undefined && <RecordLink onPress={openAttendance} arrow={!!workforce.attendance}
            label={workforce.attendance === null && workforce.attendanceWritable ? "Mark attendance" : "View attendance"} />}
        </DailySection>}
        {report.work && <DailySection compact title={day === today ? "Work executed today" : "Work executed on " + formatDay(day)}>
          {!!report.work.length && <View>{report.work.map(row => <ValueRow key={row.id} label={row.label}
            value={quantity.format(row.quantity) + " " + row.unit} />)}</View>}
          <View style={[ui.wrap, { columnGap: 12, rowGap: 0 }]}>
            {!report.work.length && <Copy small tone="muted">No work quantities recorded for this day.</Copy>}
            <RecordLink label="View Work Sheet" onPress={() => openRecord("work-log")} arrow />
          </View>
        </DailySection>}
        {report.machinery && <DailySection compact title="Machinery Usage">
          {!!report.machinery.rows.length && <View>{report.machinery.rows.map(row => <ValueRow key={row.id} label={row.name}
            detail={row.type} value={quantity.format(row.quantity) + " " + row.unit} />)}</View>}
          <View style={[ui.wrap, { columnGap: 12, rowGap: 0 }]}>
            {!report.machinery.rows.length && <Copy small tone="muted">{report.machinery.recorded
              ? "0 machines marked used." : "No machinery usage recorded for this day."}</Copy>}
            <RecordLink onPress={openMachinery} label="View usage sheet" arrow />
          </View>
        </DailySection>}
        {report.diary !== undefined && <DailySection title="Work Diary">
          {report.diary && <>
            <Copy>{report.diary.works || "No work notes recorded."}</Copy>
            {!!report.diary.remarks && <Copy tone="muted">{report.diary.remarks}</Copy>}
            {report.diary.photoCount > 0 && <Copy tone="muted" small>{report.diary.photoCount} {report.diary.photoCount === 1 ? "photo" : "photos"} attached</Copy>}
          </>}
          <View style={[ui.wrap, { columnGap: 12, rowGap: 0 }]}>
            {!report.diary && <Copy small tone="muted">No diary entry for this day.</Copy>}
            <RecordLink label="View Work Diary" onPress={() => openRecord("daily-work-notes")} arrow />
          </View>
        </DailySection>}
        {!!report.recordingLinks?.length && <DailySection title="Site records">
          <View style={[ui.wrap, { columnGap: 16, rowGap: 0 }]}>{report.recordingLinks.map(link =>
            <RecordLink key={link.id} label={link.label} onPress={() => openRecord(link.id)} arrow />)}</View>
        </DailySection>}
        {!workforce && !report.work && !report.machinery && report.diary === undefined && !report.recordingLinks?.length &&
          <Copy tone="muted">No daily activity sections are available for this site.</Copy>}
      </>}
    </Card>
    <WorkspaceFootnote />
  </Page>;
}
