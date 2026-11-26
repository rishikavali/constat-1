import { useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, List, LockKeyhole, Pin, PinOff, Plus, UserRound } from "lucide-react-native";
import type { Metric, MetricGroup, Site } from "../shared/contracts";
import { usePinnedRegisters } from "./pinned-registers";
import { trackingGroupIcon, trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { Button, Copy, Failure, Group, Loading, Page, SearchInput, Sheet, Title, ui, useChrome, useSelectionFeedback, useTheme } from "./ui";

export type Section = "on-site" | "registers" | "account";

const tabs = [
  { id: "on-site", label: "On site", icon: trackingRegisterIcon("on-site"), testID: "navigation-on-site" },
  { id: "registers", label: "Registers", icon: List, testID: "navigation-open" },
  { id: "account", label: "Account", icon: UserRound, testID: "account-open" },
] as const;

export function SectionTabs({ active, select, disabled, quick }: {
  active: Section; select?: (section: Section) => void; disabled?: boolean; quick?: () => void;
}) {
  const color = useTheme();
  const chrome = useChrome();
  const feedback = useSelectionFeedback();
  return <View style={[ui.row, { alignSelf: "stretch", gap: 10 }]}>
    <View accessibilityRole="tablist" style={[styles.tabs, ui.floating, { borderColor: color.chromeEdge, backgroundColor: chrome.backgroundColor }]}>
    {tabs.map(({ id, label, icon: Icon, testID }) => {
      const selected = id === active;
      const ink = selected ? color.text : color.muted;
      return <Pressable key={id} testID={testID} accessibilityRole="tab" accessibilityLabel={label}
        disabled={disabled} accessibilityState={{ selected, disabled }} onPress={() => { Keyboard.dismiss(); select?.(id); }}
        style={({ pressed }) => [styles.tab, { backgroundColor: pressed || selected ? color.tab : "transparent" }]}>
        <Icon size={20} color={ink} strokeWidth={id === "on-site" ? 2 : selected ? 2.5 : 1.7} />
        <Text style={[selected ? font.bold : font.medium, { fontSize: 11, lineHeight: 15, color: ink, textAlign: "center" }]}>{label}</Text>
      </Pressable>;
    })}
    </View>
    {quick && <Pressable testID="quick-record" accessibilityRole="button" accessibilityLabel="Quick Record"
      onPress={() => { feedback(); quick(); }} style={({ pressed }) => [styles.quick, ui.floating,
        { backgroundColor: color.action, opacity: pressed ? 0.8 : 1 }]}>
      <Plus size={25} color={color.actionText} />
    </Pressable>}
  </View>;
}

export function BackButton({ back, testID = "detail-back" }: { back: () => void; testID?: string }) {
  const color = useTheme();
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel="Back" onPress={back}
    style={({ pressed }) => [styles.back, { backgroundColor: pressed ? color.hover : "transparent" }]}>
    <ChevronLeft size={24} color={color.text} />
  </Pressable>;
}

export function SiteHeader({ site, choose, back, loading, detailTitle, backID }: {
  site?: Site; choose?: () => void; back?: () => void; loading?: boolean; detailTitle?: string; backID?: string;
}) {
  const color = useTheme();
  const siteLabel = site?.name ?? (loading ? "Opening site…" : "No site assigned");
  const { fontScale, width } = useWindowDimensions();
  const stacked = !back && fontScale > 1.35 && width < 455;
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
  const { fontScale } = useWindowDimensions();
  const feedback = useSelectionFeedback();
  const pins = usePinnedRegisters(visible, accountId, siteId);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [searchExpanded, setSearchExpanded] = useState<Record<string, boolean>>({});
  const [managing, setManaging] = useState(false);
  const query = search.trim().toLocaleLowerCase();
  const navigation = groups?.flatMap(group => {
    const groupMatches = group.name.toLocaleLowerCase().includes(query);
    const metrics = group.metrics.filter(metric => metric.screen !== "later" &&
      (groupMatches || metric.name.toLocaleLowerCase().includes(query)));
    return metrics.length ? [{ ...group, metrics }] : [];
  }) ?? [];
  const permitted = groups?.flatMap(group => group.metrics.filter(metric => metric.screen !== "later")) ?? [];
  const pinned = pins.ids.flatMap(id => permitted.filter(metric => metric.id === id));
  const toggle = (id: string) => { void pins.toggle(id).then(changed => { if (changed) feedback(); }); };
  const launch = (metric: Metric) => { Keyboard.dismiss(); openMetric(metric); };
  return <Page search={<SearchInput testID="navigation-search" value={search}
    change={value => { setSearch(value); setSearchExpanded({}); }} placeholder="Search registers" floating />}>
    <View style={ui.between}>
      <View style={ui.fill}><Title>Registers</Title></View>
      {permitted.length > 0 && <Button testID="manage-pins" icon={Ellipsis} pill accessibilityLabel="Manage pinned registers"
        onPress={() => { Keyboard.dismiss(); setManaging(true); }} />}
    </View>
    {loading && <Loading label="Loading tracking areas…" />}
    {error && <Failure message={error} retry={retry} />}
    {!managing && pins.error && <Copy small tone="error">{pins.error}</Copy>}
    {!query && pinned.length > 0 && <View style={{ gap: 8 }}>
      <Title small>Pinned</Title>
      <View style={ui.wrap}>
        {pinned.map(metric => {
          const Icon = trackingRegisterIcon(metric.id);
          return <Group key={metric.id} style={[ui.row, { flexBasis: fontScale > 1.3 ? "100%" : "47%", flexGrow: 1, gap: 0 }]}>
            <Pressable testID={"pinned-register-" + metric.id} accessibilityRole="button" onPress={() => launch(metric)}
              style={({ pressed }) => [ui.fill, { minHeight: 68, gap: 6, justifyContent: "center", padding: 11,
                backgroundColor: pressed ? color.hover : color.surface }]}>
              <Icon size={21} color={color.text} />
              <Text style={[ui.label, { color: color.text }]}>{metric.name}</Text>
            </Pressable>
            <View style={{ alignSelf: "flex-start" }}><Button compact kind="text" icon={PinOff} disabled={pins.disabled}
              accessibilityLabel={"Unpin " + metric.name} onPress={() => toggle(metric.id)} /></View>
          </Group>;
        })}
      </View>
    </View>}
    {groups && !navigation.length && <Copy tone="muted">{query ? "No matching registers." : "No tracking access assigned."}</Copy>}
    {!!navigation.length && <Title small>{query ? "Matching registers" : "All registers"}</Title>}
    <Group>
      {navigation.map((group, index) => {
        const open = query ? (searchExpanded[group.id] ?? true)
          : (expanded[group.id] ?? group.metrics.some(metric => metric.id === active));
        const Icon = trackingGroupIcon(group.id);
        const Chevron = open ? ChevronDown : ChevronRight;
        return <View key={group.id} style={[index > 0 && ui.rule, { borderColor: color.line }]}>
          <Pressable testID={"navigation-group-" + group.id} accessibilityRole="button" accessibilityState={{ expanded: open }}
            onPress={() => (query ? setSearchExpanded : setExpanded)(state => ({ ...state, [group.id]: !open }))}
            style={({ pressed }) => [ui.row, styles.group, { backgroundColor: pressed ? color.hover : "transparent" }]}>
            <Icon size={24} color={color.text} />
            <View style={styles.siteNames}>
              <Text style={[ui.copy, font.semibold, { color: color.text }]}>{group.name}</Text>
              {!open && <Text numberOfLines={fontScale > 1.35 ? 2 : 1} style={[ui.small, { color: color.muted }]}>
                {group.metrics.map(metric => metric.name).join(" · ")}
              </Text>}
            </View>
            <Chevron size={17} color={color.muted} />
          </Pressable>
          {open && <View style={{ paddingLeft: 14, paddingRight: 5 }}>
            {group.metrics.map(metric => {
              const MetricIcon = trackingRegisterIcon(metric.id);
              const isActive = metric.id === active;
              return <View key={metric.id} style={[ui.between, ui.rule, { borderColor: color.line }]}>
                <Pressable testID={"navigation-metric-" + metric.id}
                  accessibilityRole="button" accessibilityState={{ selected: isActive }}
                  onPress={() => launch(metric)}
                  style={({ pressed }) => [ui.row, styles.register, { flex: 1,
                    backgroundColor: pressed ? color.hover : "transparent" }]}>
                  <MetricIcon size={17} color={color.text} />
                  <Text style={[ui.copy, isActive ? font.semibold : font.medium, { flex: 1, color: color.text }]}>{metric.name}</Text>
                  <ChevronRight size={15} color={color.muted} />
                </Pressable>
                <Button testID={"pin-register-" + metric.id} icon={pins.ids.includes(metric.id) ? PinOff : Pin} kind="text"
                  accessibilityLabel={(pins.ids.includes(metric.id) ? "Unpin " : "Pin ") + metric.name}
                  disabled={pins.disabled} onPress={() => toggle(metric.id)} />
              </View>;
            })}
          </View>}
        </View>;
      })}
    </Group>
    {managing && <Sheet title="Pinned registers" close={() => setManaging(false)}>
      {pins.error && <Copy small tone="error">{pins.error}</Copy>}
      <Group>{permitted.map((metric, index) => <View key={metric.id}
        style={[index > 0 && ui.rule, { borderColor: color.line, paddingHorizontal: 8 }]}>
        <Button testID={"manage-pin-" + metric.id} label={metric.name} icon={trackingRegisterIcon(metric.id)}
          trailingIcon={pins.ids.includes(metric.id) ? PinOff : Pin}
          kind="text" leading disabled={pins.disabled} onPress={() => toggle(metric.id)}
          accessibilityLabel={(pins.ids.includes(metric.id) ? "Unpin " : "Pin ") + metric.name} />
      </View>)}</Group>
    </Sheet>}
  </Page>;
}

const styles = StyleSheet.create({
  tabs: { flex: 1, flexDirection: "row", borderWidth: 1, padding: 4, borderRadius: 30 },
  tab: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 23, gap: 2, paddingVertical: 4 },
  quick: { width: 49, height: 49, borderRadius: 25, justifyContent: "center", alignItems: "center" },
  back: { minHeight: 44, minWidth: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  context: { minHeight: 54, paddingHorizontal: 16, paddingVertical: 5, gap: 6 },
  siteControl: { maxWidth: "48%", minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 23, paddingHorizontal: 11, paddingVertical: 6, gap: 4 },
  contextDetail: { flex: 1, minHeight: 44, paddingVertical: 5, justifyContent: "center" },
  siteNames: { flex: 1, minWidth: 0, gap: 1 },
  wordmark: { fontSize: 18, lineHeight: 24, fontWeight: "800", letterSpacing: -0.5 },
  siteOption: { minHeight: 56, paddingVertical: 8, paddingHorizontal: 10, borderBottomWidth: 1 },
  group: { minHeight: 53, gap: 13, paddingVertical: 7, paddingHorizontal: 12 },
  register: { minHeight: 44, paddingVertical: 5, paddingRight: 4 },
});
