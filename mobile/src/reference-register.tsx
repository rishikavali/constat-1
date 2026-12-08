import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import type { Metric, ReferenceRegister, Site } from "../shared/contracts";
import { MobileApi, useResource } from "./client";
import { DetailLine, matchesRegister, RegisterHeader, RegisterLedger, RegisterSearch } from "./register";
import { storeIcon } from "./site-operations";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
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
  const stores = metric.id === "stores" || metric.id === "store-items";
  const custom = metric.id.startsWith("custom:");
  const compact = employees || machines || stores || custom;
  const website = site.readOnly ? undefined : stagingWebsiteUrl(result.data?.managementPath);
  const sections = result.data?.sections.map(section => ({ ...section, matches: section.records.filter(row =>
    matchesRegister({ ...row, note: row.savedFields?.map(field => field.value).join(" ") }, search)) }));
  const savedFields = detail?.savedFields?.filter(field => !custom || field.id !== "name" || field.value !== detail.title);
  const columns = section?.columns.filter(column => (column.key !== "name" || !compact && !detail?.savedFields) &&
    (!stores || !["quantity", "unit"].includes(column.key)) &&
    (!custom || !savedFields?.some(field => field.id === column.key))) ?? [];
  const quantity = detail?.cells.quantity;
  const websiteAction = website && <View style={{ alignSelf: "flex-start" }}>
    <Button testID="reference-open-website" label="Open website" kind="text" leading onPress={() => openWebsite(website)} />
  </View>;
  return <Page pullRefresh={result} search={result.data && <RegisterSearch value={search} change={setSearch} label={
    machines ? "Search machines" : employees ? "Search employees" : stores ? "Search inventory" : "Search records"
  } inline={compact} />} contentContainerStyle={compact ? { paddingHorizontal: 20, paddingTop: 18 } : undefined}>
    <RegisterHeader title={metric.name} control={employees ? websiteAction : undefined}
      description={compact ? undefined : "Reference list"} />
    {controls}
    {site.readOnly && <Notice>This site is read-only. Saved records are available.</Notice>}
    {result.loading && <Loading label="Loading the reference list…" />}
    <ReadFailure {...result} />
    {result.data && <>
      {!compact && <View style={ui.stack}>
        <Copy small tone="muted">{website ? "Manage this list on the ConStat website. Select this site there first."
          : "Contact your site administrator about changes to this list."}</Copy>
        {websiteAction}
      </View>}
      {employees && !!search.trim() && !sections?.some(section => section.matches.length) && <Copy tone="muted">No matching employees.</Copy>}
      {sections?.filter(section => !employees || !search.trim() || section.matches.length).map(section => <View key={section.id} style={{ gap: 6 }}>
        {section.heading && <Text accessibilityRole="header" style={[ui.label, { color: color.muted,
          paddingTop: 4 }]}>{section.heading}</Text>}
        <RegisterLedger key={search} heading={compact ? undefined : "Name"} valueHeading={compact ? undefined : "Status"}
          rows={section.matches} compact={compact}
          summary={row => ({ title: row.title, supporting: machines ? [row.cells.type, row.cells.meterUnit].filter(Boolean).join(" · ")
            : stores ? row.cells.specification : row.cells.designation,
            value: stores ? [row.cells.quantity, row.cells.unit].filter(Boolean).join(" ") : row.cells.status,
            status: !stores, secondaryStatus: stores ? row.cells.status : undefined,
            icon: machines || custom ? trackingRegisterIcon(metric.id) : stores ? storeIcon : undefined })}
          empty={search.trim() ? "No matching records." : "No records in this list."} countLabel={machines ? "machine" : employees ? "employee" : "record"}
          onOpen={row => setSelection({ section: section.id, row: row.id })} />
      </View>)}
      {(machines || custom) && (website ? websiteAction : <Notice>Contact your site administrator about changes to this list.</Notice>)}
      {stores && (website ? <View style={[ui.wrap, { justifyContent: "space-between" }]}>
        <View style={{ flexGrow: 1, flexBasis: 150 }}><Copy small tone="muted">Select this site on the website to manage inventory.</Copy></View>
        <Button testID="reference-open-website" label="Open website" onPress={() => openWebsite(website)} />
      </View> : <Notice>Contact your site administrator about changes to this list.</Notice>)}
    </>}
    {section && detail && <Sheet title={detail.title} prominent={machines || stores || custom} closeID="record-detail-close" close={() => setSelection(undefined)}
      context={employees && section.heading ? <Copy small tone="muted">{section.heading}</Copy> : undefined}>
      <Group style={{ paddingHorizontal: 12, borderRadius: compact ? 13 : 18 }}>
        {stores && <View style={{ paddingVertical: 12, gap: 3 }}>
          <Copy small tone="muted">Total owned quantity</Copy>
          <View style={[ui.wrap, { alignItems: "baseline" }]}>
            <Text testID="inventory-owned-quantity" selectable style={[font.bold, font.tabular, { color: color.text, fontSize: 36 }]}>{quantity || "—"}</Text>
            {!!detail.cells.unit && <Text style={[ui.label, font.semibold, { color: color.muted }]}>{detail.cells.unit}</Text>}
          </View>
        </View>}
        {savedFields?.map(({ id, label, numeric, value }, index) => <DetailLine key={id} label={label} numeric={numeric} value={value}
          status={custom && id === "status"} last={compact && !columns.length && index === savedFields.length - 1} />)}
        {columns.map((column, index) => <DetailLine key={column.key}
          label={machines && column.key === "identification" ? "Registration / ID" : column.label} numeric={column.numeric}
          status={compact && column.key === "status"} last={compact && index === columns.length - 1} value={detail.cells[column.key] || "—"} />)}
      </Group>
    </Sheet>}
  </Page>;
}
