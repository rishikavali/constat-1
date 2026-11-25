import { Pressable, Text, View } from "react-native";
import type { DailyActivity, Metric, MetricGroup, ReferenceItem, Site } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { DateBar, formatDay } from "./dates";
import { Button, Card, Copy, Failure, Loading, Page, Title, ui, useTheme } from "./ui";

function ValueRow({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  const color = useTheme();
  return <View style={[ui.between, { borderTopColor: color.line, borderTopWidth: 1, paddingTop: 9 }]}>
    <View style={{ flex: 1, gap: 2 }}><Copy>{label}</Copy>{detail && <Copy tone="muted" small>{detail}</Copy>}</View>
    <Text style={[ui.label, { color: color.text, textAlign: "right", fontVariant: ["tabular-nums"], flexShrink: 1 }]}>{value}</Text>
  </View>;
}
const quantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });

export function OnSite({ api, site, today, day, selectDay, openAttendance, openMachinery, openRecord }: {
  api: MobileApi; site: Site; today: string; day: string; selectDay: (day: string) => void; openAttendance: () => void;
  openMachinery: () => void;
  openRecord: (metric: string) => void;
}) {
  const result = useResource<DailyActivity>(api, api.sitePath(site.id, "on-site", day));
  const report = result.data;
  const workforce = report?.workforce;
  return <Page>
    <Title>On site</Title>
    <DateBar day={day} today={today} minimum={site.earliestDay} select={selectDay} />
    {site.readOnly && <Copy tone="muted">Read-only site. Saved records are available.</Copy>}
    {result.loading && <Loading label="Loading site activity…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {report && <>
      {workforce && <Card>
        <Title small>Workforce</Title>
        {workforce.attendance !== undefined && <>
          <ValueRow label="Employees present" value={workforce.attendance?.present ?? "—"} />
          <ValueRow label="Employees absent" value={workforce.attendance?.absent ?? "—"} />
        </>}
        {workforce.labour !== undefined && <ValueRow label="Labourers" value={workforce.labour ?? "—"} />}
        {workforce.attendance !== undefined && <Button onPress={openAttendance}
          label={workforce.attendance === null && workforce.attendanceWritable ? "Mark attendance" : "View attendance"} />}
      </Card>}
      {report.work && <Card>
        <Title small>{day === today ? "Work executed today" : "Work executed on " + formatDay(day)}</Title>
        {report.work.length ? report.work.map(row => <ValueRow key={row.id} label={row.label}
          value={quantity.format(row.quantity) + " " + row.unit} />)
          : <Copy tone="muted">No work quantities recorded for this day.</Copy>}
        <Button label="Open Work Sheet" onPress={() => openRecord("work-log")} />
      </Card>}
      {report.machinery && <Card>
        <Title small>Machinery Usage</Title>
        {report.machinery.rows.length ? report.machinery.rows.map(row => <ValueRow key={row.id} label={row.name}
          detail={row.type !== "—" ? row.type : undefined} value={quantity.format(row.quantity) + " " + row.unit} />)
          : <Copy tone="muted">{report.machinery.recorded ? "0 machines marked used." : "No machinery usage recorded for this day."}</Copy>}
        <Button onPress={openMachinery} label="View machinery usage" />
      </Card>}
      {report.diary !== undefined && <Card>
        <Title small>Work Diary</Title>
        {report.diary ? <>
          <Copy>{report.diary.works || "No work notes recorded."}</Copy>
          {!!report.diary.remarks && <Copy tone="muted">{report.diary.remarks}</Copy>}
          {report.diary.photoCount > 0 && <Copy tone="muted" small>{report.diary.photoCount} photos attached</Copy>}
        </> : <Copy tone="muted">No diary entry for this day.</Copy>}
        <Button label="Open Work Diary" onPress={() => openRecord("daily-work-notes")} />
      </Card>}
      {!!report.recordingLinks?.length && <Card>
        <Title small>Site records</Title>
        <View style={ui.wrap}>{report.recordingLinks.map(link =>
          <Button key={link.id} label={link.label} onPress={() => openRecord(link.id)} />)}</View>
      </Card>}
      {!workforce && !report.work && !report.machinery && report.diary === undefined && !report.recordingLinks?.length &&
        <Card><Copy tone="muted">No daily activity sections are available for this site.</Copy></Card>}
    </>}
  </Page>;
}

export function Records({ api, site, open }: { api: MobileApi; site: Site; open: (metric: Metric) => void }) {
  const color = useTheme();
  const result = useResource<MetricGroup[]>(api, api.sitePath(site.id, "metrics"));
  return <Page>
    <Title>Records</Title>
    {result.loading && <Loading label="Loading tracking areas…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {result.data?.length === 0 && <Card><Copy tone="muted">No tracking access assigned.</Copy></Card>}
    {result.data?.map(group => <Card key={group.id}>
      <Title small>{group.name}</Title>
      {group.metrics.map(metric => {
        const style = [ui.between, { borderTopColor: color.line, borderTopWidth: 1, minHeight: 46, paddingVertical: 8 }];
        return metric.screen === "later" ? <View key={metric.id} style={style}>
          <Text style={[ui.label, { color: color.text, flex: 1 }]}>{metric.name}</Text><Copy tone="muted" small>Coming later</Copy>
        </View> : <Pressable key={metric.id} accessibilityRole="button" onPress={() => open(metric)}
          style={({ pressed }) => [style, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[ui.label, { color: color.text, flex: 1 }]}>{metric.name}</Text>
          <Copy tone="muted" small>{metric.screen === "reference" ? "Reference ›" : "›"}</Copy>
        </Pressable>;
      })}
    </Card>)}
  </Page>;
}

export function ReferenceList({ api, site, metric }: { api: MobileApi; site: Site; metric: Metric }) {
  const result = useResource<ReferenceItem[]>(api, api.references(site.id, metric.id));
  return <Page>
    <Title>{metric.name}</Title>
    <Copy tone="muted">Site reference</Copy>
    {result.loading && <Loading label="Loading the reference list…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {result.data && <Card>
      {!result.data.length && <Copy tone="muted">No records in this list.</Copy>}
      {result.data.map(item => <ValueRow key={item.id} label={item.label} value={item.active ? "Active" : "Inactive"} />)}
    </Card>}
  </Page>;
}
