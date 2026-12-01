import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import type { Metric, ReferenceRegister, Site } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { DetailLine, matchesRegister, RegisterHeader, RegisterLedger, RegisterSearch } from "./register";
import { Button, Copy, Group, Loading, Notice, Page, ReadFailure, Sheet, ui, useTheme } from "./ui";
import { openWebsite, stagingWebsiteUrl } from "./website";

export function ReferenceList({ api, site, metric, controls, refresh }: {
  api: MobileApi; site: Site; metric: Pick<Metric, "id" | "name">; controls?: ReactNode; refresh?: number;
}) {
  const color = useTheme();
  const result = useResource<ReferenceRegister>(api, api.sitePath(site.id, "reference-register") + "?metric=" + encodeURIComponent(metric.id), refresh);
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<{ section: string; row: string }>();
  const section = result.data?.sections.find(item => item.id === selection?.section);
  const detail = section?.records.find(row => row.id === selection?.row);
  const machines = metric.id === "machinery";
  const employees = metric.id === "employees";
  const website = site.readOnly ? undefined : stagingWebsiteUrl(result.data?.managementPath);
  return <Page pullRefresh={result} search={result.data && <RegisterSearch value={search} change={setSearch} label={
    machines ? "Search machines" : employees ? "Search employees" : metric.id === "stores" ? "Search inventory" : "Search records"
  } />}>
    <RegisterHeader title={metric.name} description={metric.id === "stores" ? "Inventory" : "Reference list"} />
    {controls}
    {site.readOnly && <Notice>This site is read-only. Saved records are available.</Notice>}
    {result.loading && <Loading label="Loading the reference list…" />}
    <ReadFailure {...result} />
    {result.data && <>
      <View style={ui.stack}>
        <Copy small tone="muted">{website ? "Manage this list on the ConStat website. Select this site there first."
          : "Contact your site administrator about changes to this list."}</Copy>
        {website && <View style={{ alignSelf: "flex-start" }}>
          <Button testID="reference-open-website" label="Open website" kind="text" leading onPress={() => openWebsite(website)} />
        </View>}
      </View>
      {result.data.sections.map(section => <View key={section.id}>
        {section.heading && <Text accessibilityRole="header" style={[ui.label, { backgroundColor: color.pale, color: color.text,
          paddingVertical: 7, paddingHorizontal: 8, borderRadius: 4 }]}>{section.heading}</Text>}
        <RegisterLedger key={search} heading={!employees ? machines ? "Machine" : "Name" : undefined}
          valueHeading={!employees ? "Status" : undefined}
          rows={section.records.filter(row => matchesRegister({ ...row, note: row.savedFields?.map(field => field.value).join(" ") }, search))}
          summary={row => ({ title: row.title, supporting: machines ? [row.cells.type, row.cells.meterUnit].filter(Boolean).join(" · ")
            : metric.id === "stores" ? row.cells.specification : row.cells.designation,
            value: row.cells.status, status: true })}
          empty={search.trim() ? "No matching records." : "No records in this list."} countLabel={machines ? "machine" : employees ? "employee" : "record"}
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
  </Page>;
}
