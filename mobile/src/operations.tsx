import { useCallback, type ReactNode } from "react";
import { Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { DailyActivity, Site } from "../shared/contracts";
import { MobileApi, RequestError, useResource } from "./client";
import { DateBar, formatDay } from "./dates";
import { Button, Copy, Failure, Loading, Notice, Page, Title, ui, useTheme } from "./ui";

function ValueRow({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  const color = useTheme();
  return <View style={[ui.between, { borderBottomColor: color.line, borderBottomWidth: 1, paddingVertical: 8 }]}>
    <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
      <Text style={[ui.copy, { color: color.text, fontWeight: "700" }]}>{label}</Text>
      {detail && <Copy tone="muted" small>{detail}</Copy>}
    </View>
    <Text style={[ui.copy, {
      color: color.text, textAlign: "right", fontVariant: ["tabular-nums"], flexShrink: 1, maxWidth: "44%",
    }]}>{value}</Text>
  </View>;
}

function DailySection({ title, children, highlight = false }: { title: string; children: ReactNode; highlight?: boolean }) {
  const color = useTheme();
  return <View style={highlight
    ? { backgroundColor: color.pale, borderRadius: 10, padding: 12, paddingBottom: 4, gap: 8 }
    : { borderTopColor: color.line, borderTopWidth: 1, paddingTop: 10, gap: 3 }}>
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

function WorkforceCounts({ workforce }: { workforce: NonNullable<DailyActivity["workforce"]> }) {
  const color = useTheme();
  const counts = [
    ...(workforce.attendance === undefined ? [] : [
      { label: "Present", value: workforce.attendance?.present, ink: color.active.text },
      { label: "Absent", value: workforce.attendance?.absent, ink: color.absent.text },
    ]),
    ...(workforce.labour === undefined ? [] : [{ label: "Labourers", value: workforce.labour, ink: color.text }]),
  ];
  return <View style={{ flexDirection: "row" }}>
    {counts.map(({ label, value, ink }, index) => <View key={label} style={{ flex: 1, minWidth: 0, alignItems: "center",
      gap: 2, paddingHorizontal: 4, borderLeftWidth: index ? 1 : 0, borderColor: color.frame }}>
      <Text style={[ui.heading, { color: value == null ? color.muted : ink, fontVariant: ["tabular-nums"] }]}>
        {value == null ? "—" : quantity.format(value)}
      </Text>
      <Text style={[ui.small, { color: color.text, textAlign: "center" }]}>{label}</Text>
    </View>)}
  </View>;
}

export function OnSite({ api, site, today, day, refresh, selectDay, openAttendance, openMachinery, openRecord, drafts, enabled, siteUnavailable }: {
  api: MobileApi; site: Site; today: string; day: string; selectDay: (day: string) => void; openAttendance: () => void;
  openMachinery: () => void;
  openRecord: (metric: string) => void; drafts?: ReactNode; refresh?: number; enabled: boolean;
  siteUnavailable: () => void;
}) {
  const onError = useCallback((error: unknown) => {
    if (error instanceof RequestError && error.code === "site_unavailable") siteUnavailable();
  }, [siteUnavailable]);
  const result = useResource<DailyActivity>(api, api.sitePath(site.id, "on-site", day), refresh, { enabled, onError });
  const report = result.data;
  const workforce = report?.workforce;
  return <Page>
    <Title>On site</Title>
    <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} />
    {drafts}
      {site.readOnly && <Notice>Read-only site. Saved records are available.</Notice>}
      {result.loading && <Loading label="Loading site activity…" />}
      {result.error && <Failure message={result.error} retry={result.retry} />}
      {report && <>
        {workforce && <DailySection title="Workforce" highlight>
          <WorkforceCounts workforce={workforce} />
          {workforce.attendance !== undefined && <RecordLink onPress={openAttendance} arrow={!!workforce.attendance}
            label={workforce.attendance === null && workforce.attendanceWritable ? "Mark attendance" : "View attendance"} />}
        </DailySection>}
        {report.work && <DailySection title={day === today ? "Work executed today" : "Work executed on " + formatDay(day)}>
          {!!report.work.length && <View>{report.work.map(row => <ValueRow key={row.id} label={row.label}
            value={quantity.format(row.quantity) + " " + row.unit} />)}</View>}
          <View style={[ui.wrap, { columnGap: 12, rowGap: 0 }]}>
            {!report.work.length && <Copy small tone="muted">No work quantities recorded for this day.</Copy>}
            <RecordLink label="Open Work Sheet" onPress={() => openRecord("work-log")} arrow />
          </View>
        </DailySection>}
        {report.machinery && <DailySection title="Machinery Usage">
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
            <RecordLink label="Open diary" onPress={() => openRecord("daily-work-notes")} arrow />
          </View>
        </DailySection>}
        {!!report.recordingLinks?.length && <DailySection title="Site records">
          <View style={[ui.wrap, { columnGap: 16, rowGap: 0 }]}>{report.recordingLinks.map(link =>
            <RecordLink key={link.id} label={link.label} onPress={() => openRecord(link.id)} arrow />)}</View>
        </DailySection>}
        {!workforce && !report.work && !report.machinery && report.diary === undefined && !report.recordingLinks?.length &&
          <Copy tone="muted">No daily activity sections are available for this site.</Copy>}
      </>}
  </Page>;
}
