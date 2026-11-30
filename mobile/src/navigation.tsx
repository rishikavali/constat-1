import { useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, List, ListFilter, LockKeyhole, Pin, PinOff, Plus, UserRound } from "lucide-react-native";
import type { Metric, MetricGroup, Site } from "../shared/contracts";
import { usePinnedRegisters } from "./pinned-registers";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { Button, Copy, type DockAction, Failure, Group, Loading, Page, SearchInput, Sheet, Title, ui, useChrome, useSelectionFeedback, useTheme } from "./ui";

export type Section = "on-site" | "registers" | "account";

const tabs = [
  { id: "on-site", label: "On site", icon: trackingRegisterIcon("on-site"), testID: "navigation-on-site" },
  { id: "registers", label: "Registers", icon: List, testID: "navigation-open" },
  { id: "account", label: "Account", icon: UserRound, testID: "account-open" },
] as const;

export function SectionTabs({ active, select, disabled, quick, add }: {
  active: Section; select?: (section: Section) => void; disabled?: boolean; quick?: () => void; add?: DockAction;
}) {
  const color = useTheme();
  const chrome = useChrome();
  const feedback = useSelectionFeedback();
  const action = quick ? { label: "Quick Record", open: quick } : add;
  const { fontScale, width } = useWindowDimensions();
  const fitLabels = fontScale > 1.35;
  const actionAbove = !!action && fitLabels && width < 455;
  return <View style={[ui.row, styles.dock, actionAbove && styles.dockWithActionAbove]}>
    <View accessibilityRole="tablist" style={[
      styles.tabs, fitLabels && styles.wrappingTabs, actionAbove && styles.fullWidthTabs, ui.floating,
      { borderColor: color.chromeEdge, backgroundColor: chrome.backgroundColor },
    ]}>
    {tabs.map(({ id, label, icon: Icon, testID }) => {
      const selected = id === active;
      const ink = selected ? color.text : color.muted;
      return <Pressable key={id} testID={testID} accessibilityRole="tab" accessibilityLabel={label}
        disabled={disabled} accessibilityState={{ selected, disabled }} onPress={() => { Keyboard.dismiss(); select?.(id); }}
        style={({ pressed }) => [styles.tab, fitLabels ? styles.contentTab : styles.equalTab,
          { backgroundColor: pressed || selected ? color.tab : "transparent" }]}>
        <Icon size={20} color={ink} strokeWidth={id === "on-site" ? 2 : selected ? 2.5 : 1.7} />
        <Text style={[selected ? font.bold : font.medium, { fontSize: 12, lineHeight: 16, color: ink, textAlign: "center" }]}>{label}</Text>
      </Pressable>;
    })}
    </View>
    {action && <Pressable testID={quick ? "quick-record" : "register-add"} accessibilityRole="button" accessibilityLabel={action.label}
      onPress={() => { Keyboard.dismiss(); feedback(); action.open(); }} style={({ pressed }) => [styles.quick, ui.floating,
        { backgroundColor: color.action, opacity: pressed ? 0.8 : 1 }]}>
      <Plus size={25} color={color.actionText} />
    </Pressable>}
  </View>;
}

export function BackButton({ back, label, testID = "detail-back" }: { back: () => void; label?: string; testID?: string }) {
  const color = useTheme();
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label ? "Back to " + label : "Back"} onPress={back}
    style={({ pressed }) => [ui.row, styles.back, { backgroundColor: pressed ? color.hover : "transparent" }]}>
    <ChevronLeft size={21} color={color.text} />
    {label && <Text style={[ui.label, { color: color.text }]}>{label}</Text>}
  </Pressable>;
}

export function SiteHeader({ site, choose, back, loading, detailTitle, backID, backLabel }: {
  site?: Site; choose?: () => void; back?: () => void; loading?: boolean; detailTitle?: string; backID?: string; backLabel?: string;
}) {
  const color = useTheme();
  const siteLabel = site?.name ?? (loading ? "Opening site…" : "No site assigned");
  const { fontScale, width } = useWindowDimensions();
  const stacked = !back && fontScale > 1.35 && width < 455;
  if (back && backLabel) return <View style={{ paddingHorizontal: 16, paddingTop: 3, backgroundColor: color.background }}>
    <View style={{ alignSelf: "flex-start" }}><BackButton back={back} testID={backID} label={backLabel} /></View>
    {site && choose && <View style={{ alignSelf: "flex-start", maxWidth: "100%" }}>
      <Button testID="site-switcher" label={siteLabel} kind="text" leading subdued trailingIcon={ChevronDown}
        accessibilityLabel={"Current site, " + siteLabel} onPress={() => { Keyboard.dismiss(); choose(); }} />
    </View>}
  </View>;
  return <View style={[ui.row, styles.context, { backgroundColor: color.background },
    stacked && { flexDirection: "column", alignItems: "stretch", gap: 3 }]}>
    {back ? <BackButton back={back} testID={backID} /> : <View style={[styles.siteNames, stacked && { flex: 0 }]}>
      <Text style={[styles.wordmark, { color: color.text }]}>ConStat</Text>
      {!!site?.companyName && <Text numberOfLines={2} style={[ui.small, { color: color.muted }]}>{site.companyName}</Text>}
    </View>}
    <Pressable testID="site-switcher" accessibilityRole="button" disabled={!site || !choose}
      accessibilityLabel={[site?.companyName, "Current site", siteLabel].filter(Boolean).join(", ")}
      accessibilityState={{ disabled: !site || !choose }} onPress={() => { Keyboard.dismiss(); choose?.(); }}
      style={({ pressed }) => [ui.row, back ? styles.contextDetail : styles.siteControl,
        { borderColor: color.frame, backgroundColor: pressed ? color.hover : back ? "transparent" : color.surface },
        stacked && { maxWidth: "100%", alignSelf: "flex-start" }]}>
      {back ? <View style={styles.siteNames}>
        <Text numberOfLines={2} style={[ui.label, { color: color.text, textAlign: "center" }]}>{detailTitle ?? siteLabel}</Text>
        {!!site?.companyName && <Text numberOfLines={1} style={[font.regular, { fontSize: 12, color: color.muted, textAlign: "center" }]}>
          {detailTitle ? siteLabel + " · " : ""}{site.companyName}
        </Text>}
      </View> : <Text numberOfLines={2} style={[ui.label, { color: color.text, flexShrink: 1 }]}>{siteLabel}</Text>}
      {site && choose && <ChevronDown size={15} color={color.text} />}
    </Pressable>
    {back && <View style={{ width: 39 }} />}
  </View>;
}

export function SitePicker({ current, sites, choose, close, loading, error, retry }: {
  current?: Site; sites: Site[]; choose: (site: Site) => void; close: () => void;
  loading?: boolean; error?: string; retry: () => void;
}) {
  const color = useTheme();
  const [search, setSearch] = useState("");
  const words = search.trim().toLocaleLowerCase().split(/\s+/);
  const companies = new Map<string, Site[]>();
  for (const site of sites) {
    const company = site.companyName ?? "";
    const searchable = (company + " " + site.name).toLocaleLowerCase();
    if (words.every(word => searchable.includes(word))) companies.set(company, [...(companies.get(company) ?? []), site]);
  }
  return <Sheet title="Switch site" close={close} avoidKeyboard
    footer={<SearchInput testID="site-search" value={search} change={setSearch} placeholder="Search sites" floating />}>
    {loading && <Loading label="Loading other sites…" />}
    {error && <Failure message={error} retry={retry} />}
    {!loading && !error && !companies.size && <Copy tone="muted">No matching sites.</Copy>}
    {[...companies].map(([company, options]) => <View key={company}>
      {!!company && <Text style={[ui.label, { color: color.muted, paddingTop: 6, paddingBottom: 8 }]}>{company}</Text>}
      {options.map(site => {
        const selected = site.id === current?.id;
        return <Pressable key={site.id} testID={"site-option-" + site.id} accessibilityRole="button"
          accessibilityState={{ selected }} onPress={() => { Keyboard.dismiss(); choose(site); }}
          style={({ pressed }) => [ui.between, styles.siteOption, { borderColor: color.line,
            backgroundColor: pressed || selected ? color.pale : color.surface }]}>
          <View style={styles.siteNames}>
            <Text style={[ui.label, { color: color.text }]}>{site.name}</Text>
            <Copy small tone="muted">{selected ? site.readOnly ? "Current site · Read-only" : "Current site"
              : site.readOnly ? "Read-only" : "Available site"}</Copy>
          </View>
          {selected ? <Check size={18} color={color.text} /> : site.readOnly ? <LockKeyhole size={17} color={color.muted} /> : null}
        </Pressable>;
      })}
    </View>)}
  </Sheet>;
}

export function RegisterDirectory({ active, groups, loading, error, retry, openMetric, accountId, siteId, visible }: {
  active?: string; groups?: MetricGroup[]; loading: boolean; error?: string; retry: () => void; openMetric: (metric: Metric) => void;
  accountId: string; siteId?: string; visible: boolean;
}) {
  const color = useTheme();
  const feedback = useSelectionFeedback();
  const pins = usePinnedRegisters(visible, accountId, siteId);
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [managing, setManaging] = useState(false);
  const available = groups?.map(group => ({ ...group, metrics: group.metrics.filter(metric => metric.screen !== "later") }))
    .filter(group => group.metrics.length) ?? [];
  const allowed = available.flatMap(group => group.metrics);
  const selectedGroup = available.find(group => group.id === groupFilter);
  const terms = search.trim().toLocaleLowerCase().split(/\s+/);
  const rows = (selectedGroup?.metrics ?? allowed).filter(metric =>
    (!pinnedOnly || pins.ids.includes(metric.id)) && terms.every(term => metric.name.toLocaleLowerCase().includes(term)));
  const toggle = (id: string) => { void pins.toggle(id).then(changed => { if (changed) feedback(); }); };
  function chooseGroup(id: string, pinned = false) {
    setGroupFilter(id);
    setPinnedOnly(pinned);
    setFiltering(false);
  }
  return <Page search={<SearchInput testID="navigation-search" value={search} change={setSearch} placeholder="Search registers" floating />}>
    <Title>Registers</Title>
    {!!allowed.length && <View style={[ui.wrap, { justifyContent: "space-between" }]}>
      <View style={{ maxWidth: "84%" }}>
        <Button testID="register-group-filter" icon={ListFilter} label={pinnedOnly ? "Pinned registers" : selectedGroup?.name ?? "All groups"}
          trailingIcon={ChevronDown} pill onPress={() => { Keyboard.dismiss(); setFiltering(true); }} />
      </View>
      <Button testID="manage-pins" icon={Ellipsis} pill accessibilityLabel="Manage pinned registers"
        onPress={() => { Keyboard.dismiss(); setManaging(true); }} />
    </View>}
    {loading && <Loading label="Loading tracking areas…" />}
    {error && <Failure message={error} retry={retry} />}
    {!managing && pins.error && <Copy small tone="error">{pins.error}</Copy>}
    {groups && !rows.length && <Copy tone="muted">{search.trim() || pinnedOnly ? "No matching registers." : "No tracking access assigned."}</Copy>}
    {!!rows.length && <Group raised style={{ paddingHorizontal: 14, gap: 3 }}>
      {rows.map((metric, index) => <View key={metric.id} style={[index > 0 && ui.rule, { borderColor: color.line }]}>
        <Button testID={"navigation-metric-" + metric.id} label={metric.name} icon={trackingRegisterIcon(metric.id)}
          kind="text" leading trailingIcon={ChevronRight} selected={metric.id === active}
          onPress={() => { Keyboard.dismiss(); openMetric(metric); }} />
      </View>)}
    </Group>}
    {filtering && <Sheet title="Register groups" close={() => setFiltering(false)}>
      <Button testID="register-group-all" label="All groups" selected={!selectedGroup && !pinnedOnly} onPress={() => chooseGroup("")} />
      {available.map(group => <Button key={group.id} testID={"register-filter-" + group.id}
        label={group.name} selected={selectedGroup === group} onPress={() => chooseGroup(group.id)} />)}
      {!!pins.ids.length && <Button testID="register-group-pinned" label="Pinned registers" selected={pinnedOnly}
        onPress={() => chooseGroup("", true)} />}
    </Sheet>}
    {managing && <Sheet title="Pinned registers" close={() => setManaging(false)}>
      {pins.error && <Copy small tone="error">{pins.error}</Copy>}
      <Group>{allowed.map((metric, index) => <View key={metric.id}
        style={[index > 0 && ui.rule, { borderColor: color.line, paddingHorizontal: 8 }]}>
        <Button testID={"manage-pin-" + metric.id} label={metric.name} icon={trackingRegisterIcon(metric.id)}
          trailingIcon={pins.ids.includes(metric.id) ? PinOff : Pin} kind="text" leading disabled={pins.disabled}
          onPress={() => toggle(metric.id)} accessibilityLabel={(pins.ids.includes(metric.id) ? "Unpin " : "Pin ") + metric.name} />
      </View>)}</Group>
    </Sheet>}
  </Page>;
}

const styles = StyleSheet.create({
  dock: { alignSelf: "stretch", gap: 10 },
  dockWithActionAbove: { flexDirection: "column-reverse", alignItems: "flex-end" },
  tabs: { flex: 1, flexDirection: "row", borderWidth: 1, padding: 4, borderRadius: 32 },
  wrappingTabs: { flexWrap: "wrap" },
  fullWidthTabs: { flex: 0, alignSelf: "stretch" },
  tab: { minWidth: 44, minHeight: 49, alignItems: "center", justifyContent: "center", borderRadius: 25, gap: 2, paddingVertical: 4 },
  equalTab: { flex: 1 },
  contentTab: { flexGrow: 1, paddingHorizontal: 2 },
  quick: { width: 49, height: 49, borderRadius: 25, justifyContent: "center", alignItems: "center" },
  back: { minHeight: 44, minWidth: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  context: { minHeight: 54, paddingHorizontal: 16, paddingVertical: 5, gap: 6 },
  siteControl: { maxWidth: "48%", minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 23, paddingHorizontal: 11, paddingVertical: 6, gap: 4 },
  contextDetail: { flex: 1, minHeight: 44, paddingVertical: 5, justifyContent: "center" },
  siteNames: { flex: 1, minWidth: 0, gap: 1 },
  wordmark: { ...font.bold, fontSize: 20, lineHeight: 24, letterSpacing: -0.5 },
  siteOption: { minHeight: 56, paddingVertical: 8, paddingHorizontal: 10, borderBottomWidth: 1 },
});
