import { useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { CalendarDays, ChevronDown } from "lucide-react-native";
import type { Metric, ReferenceRegister, RegisterColumn, RegisterRow, Site } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { shiftDay } from "./dates";
import { matchesRegister, RegisterHeader, RegisterTable, RegisterToolbar, WorkspaceFootnote } from "./register";
import { Button, Copy, Failure, Loading, Notice, Page, Sheet, Title, ui } from "./ui";

const periods = [
  { name: "All time", days: null }, { name: "Today", days: 0 }, { name: "Last 7 days", days: 6 },
  { name: "Last 30 days", days: 29 },
] as const;

export function ReferenceList({ api, site, metric, today }: { api: MobileApi; site: Site; metric: Metric; today: string }) {
  const result = useResource<ReferenceRegister>(api, api.sitePath(site.id, "reference-register") + "?metric=" + encodeURIComponent(metric.id));
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<(typeof periods)[number]>(periods[0]);
  const [selectPeriod, setSelectPeriod] = useState(false);
  const [detail, setDetail] = useState<{ row: RegisterRow; columns: RegisterColumn[] }>();
  const { width } = useWindowDimensions();
  const machines = metric.id === "machinery";
  const datePicker = machines ? <Button label={period.name} icon={CalendarDays} trailingIcon={ChevronDown} leading
    accessibilityLabel={"Machine date filter, " + period.name} onPress={() => setSelectPeriod(true)} /> : undefined;
  const minimum = period.days === null ? null : shiftDay(today, -period.days);
  return <Page>
    <RegisterHeader title={metric.name} metric={metric.id} control={width >= 370 ? datePicker : undefined} />
    {width < 370 && datePicker}
    {site.readOnly && <Notice>This site is read-only. Saved records are available.</Notice>}
    {result.loading && <Loading label="Loading the reference list…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {result.data && <>
      <RegisterToolbar value={search} change={setSearch} placeholder={
        machines ? "Search machines…" : metric.id === "employees" ? "Search employees…" : "Search records…"
      } />
      {result.data.sections.map(section => <View key={section.id} style={{ gap: 10 }}>
        {section.heading && <Title small>{section.heading}</Title>}
        <RegisterTable key={search + ":" + period.name} columns={section.columns}
          rows={section.records.filter(row => (!minimum || (row.addedOn && row.addedOn >= minimum && row.addedOn <= today)) && matchesRegister(row, search))}
          empty={search.trim() || minimum ? "No matching records." : "No records in this list."}
          countLabel={machines ? "machine" : "record"} onOpen={row => setDetail({ row, columns: section.columns })} />
      </View>)}
    </>}
    <WorkspaceFootnote />
    {detail && <Sheet title={detail.row.title} close={() => setDetail(undefined)}>
      {detail.columns.map(column => <View key={column.key} style={ui.stack}>
        <Copy small tone="muted">{column.label}</Copy><Copy>{detail.row.cells[column.key] || "—"}</Copy>
      </View>)}
    </Sheet>}
    {selectPeriod && <Sheet title="Date range" close={() => setSelectPeriod(false)}>
      {periods.map(choice => <Button key={choice.name} label={choice.name} selected={choice === period}
        onPress={() => { setPeriod(choice); setSelectPeriod(false); }} />)}
    </Sheet>}
  </Page>;
}
