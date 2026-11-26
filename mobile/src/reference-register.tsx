import { useState } from "react";
import { Text, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import type { Metric, ReferenceRegister, RegisterColumn, RegisterRow, Site } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { shiftDay } from "./dates";
import { DetailLine, matchesRegister, RegisterHeader, RegisterLedger, RegisterSearch } from "./register";
import { Button, Failure, Group, Loading, Notice, Page, Sheet, ui, useTheme } from "./ui";

const periods = [
  { name: "All time", days: null }, { name: "Today", days: 0 }, { name: "Last 7 days", days: 6 },
  { name: "Last 30 days", days: 29 },
] as const;

export function ReferenceList({ api, site, metric, today }: { api: MobileApi; site: Site; metric: Metric; today: string }) {
  const color = useTheme();
  const result = useResource<ReferenceRegister>(api, api.sitePath(site.id, "reference-register") + "?metric=" + encodeURIComponent(metric.id));
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<(typeof periods)[number]>(periods[0]);
  const [selectPeriod, setSelectPeriod] = useState(false);
  const [detail, setDetail] = useState<{ row: RegisterRow; columns: RegisterColumn[] }>();
  const machines = metric.id === "machinery";
  const employees = metric.id === "employees";
  const datePicker = machines ? <Button kind="text" compact label={period.name} trailingIcon={ChevronDown}
    accessibilityLabel={"Machine date filter, " + period.name} onPress={() => setSelectPeriod(true)} /> : undefined;
  const minimum = period.days === null ? null : shiftDay(today, -period.days);
  return <Page search={result.data && <RegisterSearch value={search} change={setSearch} placeholder={
    machines ? "Search machines…" : metric.id === "employees" ? "Search employees…" : "Search records…"
  } />}>
    <RegisterHeader title={metric.name} metric={metric.id} description="Reference list" control={datePicker} />
    {site.readOnly && <Notice>This site is read-only. Saved records are available.</Notice>}
    {result.loading && <Loading label="Loading the reference list…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {result.data && <>
      {result.data.sections.map(section => <View key={section.id}>
        {section.heading && <Text accessibilityRole="header" style={[ui.label, { backgroundColor: color.pale, color: color.text,
          paddingVertical: 7, paddingHorizontal: 8, borderRadius: 4 }]}>{section.heading}</Text>}
        <RegisterLedger key={search + ":" + period.name} heading={!employees ? machines ? "Machine" : "Name" : undefined}
          valueHeading={!employees ? "Status" : undefined}
          rows={section.records.filter(row => (!minimum || (row.addedOn && row.addedOn >= minimum && row.addedOn <= today)) && matchesRegister(row, search))}
          summary={row => ({ title: row.title, supporting: machines ? [row.cells.type, row.cells.meterUnit].filter(Boolean).join(" · ")
            : row.cells.designation, value: row.cells.status, status: true })}
          empty={search.trim() || minimum ? "No matching records." : "No records in this list."} countLabel={machines ? "machine" : employees ? "employee" : "record"}
          onOpen={row => setDetail({ row, columns: section.columns })} />
      </View>)}
    </>}
    {detail && <Sheet title={detail.row.title} closeID="record-detail-close" close={() => setDetail(undefined)}>
      <Group style={{ paddingHorizontal: 12 }}>
        {detail.columns.map(column => <DetailLine key={column.key} label={column.label} numeric={column.numeric}
          value={detail.row.cells[column.key] || "—"} />)}
      </Group>
    </Sheet>}
    {selectPeriod && <Sheet title="Date range" close={() => setSelectPeriod(false)}>
      {periods.map(choice => <Button key={choice.name} label={choice.name} selected={choice === period}
        onPress={() => { setPeriod(choice); setSelectPeriod(false); }} />)}
    </Sheet>}
  </Page>;
}
