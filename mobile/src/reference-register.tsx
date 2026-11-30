import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import type { Metric, ReferenceRegister, Site } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { shiftDay } from "./dates";
import { DetailLine, matchesRegister, RegisterHeader, RegisterLedger, RegisterSearch } from "./register";
import { Button, Failure, Group, Loading, Notice, Page, Sheet, ui, useTheme } from "./ui";

const periods = [
  { name: "All time", days: null }, { name: "Today", days: 0 }, { name: "Last 7 days", days: 6 },
  { name: "Last 30 days", days: 29 },
] as const;

export function ReferenceList({ api, site, metric, today, controls, refresh }: {
  api: MobileApi; site: Site; metric: Pick<Metric, "id" | "name">; today: string; controls?: ReactNode; refresh?: number;
}) {
  const color = useTheme();
  const result = useResource<ReferenceRegister>(api, api.sitePath(site.id, "reference-register") + "?metric=" + encodeURIComponent(metric.id), refresh);
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<(typeof periods)[number]>(periods[0]);
  const [selectPeriod, setSelectPeriod] = useState(false);
  const [selection, setSelection] = useState<{ section: string; row: string }>();
  const section = result.data?.sections.find(item => item.id === selection?.section);
  const detail = section?.records.find(row => row.id === selection?.row);
  const machines = metric.id === "machinery";
  const employees = metric.id === "employees";
  const datePicker = machines ? <Button kind="text" compact label={period.name} trailingIcon={ChevronDown}
    accessibilityLabel={"Machine date filter, " + period.name} onPress={() => setSelectPeriod(true)} /> : undefined;
  const minimum = period.days === null ? null : shiftDay(today, -period.days);
  return <Page search={result.data && <RegisterSearch value={search} change={setSearch} placeholder={
    machines ? "Search machines…" : metric.id === "employees" ? "Search employees…" : metric.id === "stores" ? "Search inventory…" : "Search records…"
  } />}>
    <RegisterHeader title={metric.name} metric={metric.id} description={metric.id === "stores" ? "Inventory" : "Reference list"} control={datePicker} />
    {controls}
    {site.readOnly && <Notice>This site is read-only. Saved records are available.</Notice>}
    {result.loading && <Loading label="Loading the reference list…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {result.data && <>
      {result.data.sections.map(section => <View key={section.id}>
        {section.heading && <Text accessibilityRole="header" style={[ui.label, { backgroundColor: color.pale, color: color.text,
          paddingVertical: 7, paddingHorizontal: 8, borderRadius: 4 }]}>{section.heading}</Text>}
        <RegisterLedger key={search + ":" + period.name} heading={!employees ? machines ? "Machine" : "Name" : undefined}
          valueHeading={!employees ? "Status" : undefined}
          rows={section.records.filter(row => (!minimum || (row.addedOn && row.addedOn >= minimum && row.addedOn <= today)) && matchesRegister({ ...row, note: row.savedFields?.map(field => field.value).join(" ") }, search))}
          summary={row => ({ title: row.title, supporting: machines ? [row.cells.type, row.cells.meterUnit].filter(Boolean).join(" · ")
            : metric.id === "stores" ? row.cells.specification : row.cells.designation,
            value: row.cells.status, status: true })}
          empty={search.trim() || minimum ? "No matching records." : "No records in this list."} countLabel={machines ? "machine" : employees ? "employee" : "record"}
          onOpen={row => setSelection({ section: section.id, row: row.id })} />
      </View>)}
    </>}
    {section && detail && <Sheet title={detail.title} closeID="record-detail-close" close={() => setSelection(undefined)}>
      <Group style={{ paddingHorizontal: 12 }}>
        {detail.savedFields?.map(field => <DetailLine key={field.id} label={field.label} numeric={field.numeric} value={field.value} />)}
        {section.columns.filter(column => !detail.savedFields || column.key !== "name").map(column => <DetailLine key={column.key} label={column.label} numeric={column.numeric}
          value={detail.cells[column.key] || "—"} />)}
      </Group>
    </Sheet>}
    {selectPeriod && <Sheet title="Date range" close={() => setSelectPeriod(false)}>
      {periods.map(choice => <Button key={choice.name} label={choice.name} selected={choice === period}
        onPress={() => { setPeriod(choice); setSelectPeriod(false); }} />)}
    </Sheet>}
  </Page>;
}
