import { useState, type ComponentRef, type RefObject } from "react";
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { BlurTargetView, BlurView } from "expo-blur";
import { Check, ChevronDown, ChevronLeft, ChevronRight, List, ListFilter, LockKeyhole, Pin, UserRound } from "lucide-react-native";
import type { Metric, MetricGroup, Site } from "../shared/contracts";
import { usePinnedRegisters } from "./pinned-registers";
import { RegisterSearch } from "./register";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { Button, Copy, Failure, Group, Loading, Page, ReadFailure, SearchInput, Sheet, Title, type PullRefresh, ui, useReduceTransparency, useSelectionFeedback, useTheme } from "./ui";

export type Section = "on-site" | "registers" | "account";

const tabs = [
  { id: "on-site", label: "On site", icon: trackingRegisterIcon("on-site"), testID: "navigation-on-site" },
  { id: "registers", label: "Registers", icon: List, testID: "navigation-open" },
  { id: "account", label: "Account", icon: UserRound, testID: "account-open" },
] as const;

const androidDockBlur = Platform.OS === "android" && Number(Platform.Version) >= 31;
export const DockBackdrop = androidDockBlur ? BlurTargetView : View;

export function SectionTabs({ active, select, disabled, disableRegisters, backdrop }: {
  active: Section; select?: (section: Section) => void; disabled?: boolean; disableRegisters?: boolean;
  backdrop?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const color = useTheme();
  const reduceTransparency = useReduceTransparency();
  const glass = !!backdrop && (Platform.OS === "ios" ? !reduceTransparency : androidDockBlur);
  const selection = glass ? color.dockSelection : color.tab;
  return <View accessibilityRole="tablist" style={[styles.tabs,
    { borderColor: glass ? color.chromeEdge : color.line, backgroundColor: glass ? "transparent" : color.surface }]}>
    {glass && <BlurView pointerEvents="none" aria-hidden style={styles.dockBlur} blurTarget={androidDockBlur ? backdrop : undefined}
      blurMethod="dimezisBlurViewSdk31Plus" intensity={58} tint={color.mode === "dark" ? "systemThinMaterialDark" : "systemThinMaterialLight"}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color.dockWash }]} />
    </BlurView>}
    {tabs.map(({ id, label, icon: Icon, testID }) => {
      const selected = id === active;
      const ink = selected ? color.text : color.muted;
      const unavailable = disabled || disableRegisters && id === "registers";
      return <Pressable key={id} testID={testID} accessibilityRole="tab" accessibilityLabel={label}
        disabled={unavailable} accessibilityState={{ selected, disabled: unavailable }} onPress={() => { Keyboard.dismiss(); select?.(id); }}
        style={({ pressed }) => [styles.tab, { backgroundColor: pressed ? color.hover : selected ? selection : "transparent" }]}>
        <Icon size={18} color={ink} strokeWidth={1.75} />
        <Text style={[styles.tabLabel, { color: ink }]}>{label}</Text>
      </Pressable>;
    })}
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

export function SiteHeader({ site, choose, back, loading, detailTitle, backID, backLabel, centeredBack }: {
  site?: Site; choose?: () => void; back?: () => void; loading?: boolean; detailTitle?: string; backID?: string; backLabel?: string;
  centeredBack?: boolean;
}) {
  const color = useTheme();
  const siteLabel = site?.name ?? (loading ? "Opening site…" : "ConStat");
  const label = ["Current site", siteLabel, site?.companyName].filter(Boolean).join(", ");
  function switchSite() { Keyboard.dismiss(); choose?.(); }
  const names = <View style={[ui.fill, { alignItems: "center", justifyContent: "center", minWidth: 0 }]}>
    <Text numberOfLines={2} style={[ui.label, font.semibold, { color: color.text, textAlign: "center" }]}>{siteLabel}</Text>
    {!!site?.companyName && <Text numberOfLines={1} style={[styles.caption, { color: color.muted }]}>{site.companyName}</Text>}
  </View>;
  const headerRule = { marginHorizontal: 20, minHeight: 54, paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line };
  if (!site && !back) return <View style={[ui.row, headerRule]}>{names}</View>;
  if (back && centeredBack && site) return <View style={[ui.row, headerRule]}>
    <BackButton back={back} testID={backID} />
    <Pressable style={[ui.fill, { minHeight: 44, justifyContent: "center" }]} testID="site-switcher"
      accessibilityRole="button" accessibilityLabel={label} disabled={!choose} onPress={switchSite}>
      {names}
    </Pressable>
    <View style={{ width: 44 }} />
  </View>;
  if (!back && site && choose) return <Pressable testID="site-switcher" accessibilityRole="button" accessibilityLabel={label}
    onPress={switchSite} style={({ pressed }) => [ui.row, headerRule, { backgroundColor: pressed ? color.hover : color.background }]}>
    <View style={{ width: 44 }} />
    {names}
    <View style={{ width: 44, alignItems: "center" }}><ChevronDown aria-hidden size={18} color={color.text} /></View>
  </Pressable>;
  if (back && backLabel) return <View style={{ paddingHorizontal: 16, paddingTop: 3, backgroundColor: color.background }}>
    <View style={{ alignSelf: "flex-start" }}><BackButton back={back} testID={backID} label={backLabel} /></View>
    {site && choose && <View style={{ alignSelf: "flex-start", maxWidth: "100%" }}>
      <Button testID="site-switcher" label={siteLabel} kind="text" leading subdued trailingIcon={ChevronDown}
        accessibilityLabel={"Current site, " + siteLabel} onPress={() => { Keyboard.dismiss(); choose(); }} />
    </View>}
  </View>;
  return <View style={[ui.row, styles.context, { backgroundColor: color.background }]}>
    {back && <BackButton back={back} testID={backID} />}
    <Pressable testID="site-switcher" accessibilityRole="button" disabled={!site || !choose}
      accessibilityLabel={label} accessibilityState={{ disabled: !site || !choose }} onPress={switchSite}
      style={({ pressed }) => [ui.row, back ? styles.contextDetail : styles.siteControl,
        { borderColor: color.frame, backgroundColor: pressed ? color.hover : back ? "transparent" : color.surface }]}>
      {back ? <View style={styles.siteNames}>
        <Text numberOfLines={1} style={[ui.label, { color: color.text, textAlign: "center" }]}>{detailTitle ?? siteLabel}</Text>
        {!!detailTitle && <Text numberOfLines={1} style={[font.regular, { fontSize: 12, color: color.muted, textAlign: "center" }]}>{siteLabel}</Text>}
      </View> : <View style={styles.siteNames}>
        <Text numberOfLines={2} style={[ui.label, font.semibold, { color: color.text }]}>{siteLabel}</Text>
        {!!site?.companyName && <Text numberOfLines={1} style={[ui.small, { color: color.muted }]}>{site.companyName}</Text>}
      </View>}
      {site && choose && <ChevronDown size={15} color={color.text} />}
    </Pressable>
    {back ? <View style={{ width: 39 }} /> : <Text style={[styles.wordmark, { color: color.muted }]}>ConStat</Text>}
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
  return <Sheet title="Switch site" prominent close={close} avoidKeyboard>
    <SearchInput testID="site-search" value={search} change={setSearch} placeholder="Search sites" opaque />
    {loading && <Loading label="Loading other sites…" />}
    {error && <Failure message={error} retry={retry} />}
    {!loading && !error && !companies.size && <Copy tone="muted">No matching sites.</Copy>}
    {[...companies].map(([company, options]) => <View key={company} style={{ gap: 6 }}>
      {!!company && <Text accessibilityRole="header" style={[styles.sectionLabel, { color: color.muted }]}>{company}</Text>}
      {options.map(site => {
        const selected = site.id === current?.id;
        return <Pressable key={site.id} testID={"site-option-" + site.id} accessibilityRole="button"
          accessibilityState={{ selected }} onPress={() => { Keyboard.dismiss(); choose(site); }}
          style={({ pressed }) => [ui.between, styles.siteOption, selected && { minHeight: 62 },
            { backgroundColor: pressed || selected ? color.pale : "transparent" }]}>
          <View style={styles.siteNames}>
            <Text style={[ui.label, font.semibold, { color: color.text }]}>{site.name}</Text>
            {(selected || site.readOnly) && <Text style={[styles.caption, { color: color.muted }]}>
              {selected ? site.readOnly ? "Current site · Read-only" : "Current site" : "Read-only"}
            </Text>}
          </View>
          {selected ? <Check aria-hidden size={18} color={color.text} />
            : site.readOnly ? <LockKeyhole aria-hidden size={16} color={color.muted} />
              : <ChevronRight aria-hidden size={16} color={color.text} />}
        </Pressable>;
      })}
    </View>)}
  </Sheet>;
}

function RegisterLabel({ metric }: { metric: Metric }) {
  const color = useTheme();
  const Icon = trackingRegisterIcon(metric.id === "work-log" ? "work" : metric.id);
  return <>
    <View style={[styles.registerIcon, { backgroundColor: color.pale }]}>
      <Icon aria-hidden size={16} color={color.text} />
    </View>
    <Text style={[ui.label, ui.fill, { color: color.text }]}>{metric.name}</Text>
  </>;
}

export function RegisterDirectory({ active, groups, loading, error, reload, pullRefresh, openMetric, accountId, siteId, visible }: {
  active?: string; groups?: MetricGroup[]; loading: boolean; error?: string; reload: () => void; pullRefresh?: PullRefresh; openMetric: (metric: Metric) => void;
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
  const matchingGroups = (selectedGroup ? [selectedGroup] : available).map(group => ({
    ...group, metrics: group.metrics.filter(metric =>
      (!pinnedOnly || pins.ids.includes(metric.id)) && terms.every(term => metric.name.toLocaleLowerCase().includes(term))),
  })).filter(group => group.metrics.length);
  const toggle = (id: string) => { void pins.toggle(id).then(changed => { if (changed) feedback(); }); };
  function chooseGroup(id: string, pinned = false) {
    setGroupFilter(id);
    setPinnedOnly(pinned);
    setFiltering(false);
  }
  const filters = [
    { key: "register-group-all", label: "All groups", id: "", selected: !selectedGroup && !pinnedOnly },
    { key: "register-group-pinned", label: "Pinned registers", id: "", pinned: true, selected: pinnedOnly },
    ...available.map(group => ({ key: "register-filter-" + group.id, label: group.name, id: group.id, selected: selectedGroup === group })),
  ];
  return <Page search={<View style={{ marginHorizontal: 4 }}>
    <RegisterSearch testID="navigation-search" value={search} change={setSearch} label="Search registers" inline />
  </View>} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 18, gap: 12 }} pullRefresh={pullRefresh}>
    <Title>Registers</Title>
    {!!allowed.length && <View style={[ui.wrap, { justifyContent: "space-between" }]}>
      <Button testID="register-group-filter" icon={ListFilter} label={pinnedOnly ? "Pinned registers" : selectedGroup?.name ?? "All groups"}
        trailingIcon={ChevronDown} expanded={filtering} onPress={() => { Keyboard.dismiss(); setFiltering(true); }} />
      <Button testID="manage-pins" icon={Pin} label="Manage pins" expanded={managing}
        onPress={() => { Keyboard.dismiss(); setManaging(true); }} />
    </View>}
    {loading && <Loading label="Loading tracking areas…" />}
    <ReadFailure error={error} data={groups} reload={reload} />
    {!managing && pins.error && <Copy small tone="error">{pins.error}</Copy>}
    {groups && !matchingGroups.length && <View style={ui.stack}>
      <Copy tone="muted">{search.trim() ? "No matching registers." : pinnedOnly ? "No pinned registers." : "No tracking access assigned."}</Copy>
      {(search.trim() || pinnedOnly) && <Copy small tone="muted">{search.trim()
        ? "Clear the search or choose another group." : "Use Manage pins to add a register."}</Copy>}
    </View>}
    {matchingGroups.map(group => <View key={group.id} style={{ gap: 5 }}>
      <Text accessibilityRole="header" style={[styles.sectionLabel, { color: color.muted }]}>{group.name}</Text>
      <Group style={{ borderRadius: 14, paddingHorizontal: 12 }}>
        {group.metrics.map((metric, index) => <Pressable key={metric.id} testID={"navigation-metric-" + metric.id}
          accessibilityRole="button" accessibilityState={{ selected: metric.id === active }}
          onPress={() => { Keyboard.dismiss(); openMetric(metric); }}
          style={({ pressed }) => [ui.row, styles.directoryRow, index > 0 && ui.rule,
            { borderColor: color.line, backgroundColor: pressed || metric.id === active ? color.hover : "transparent" }]}>
          <RegisterLabel metric={metric} />
          <ChevronRight aria-hidden size={16} color={color.text} />
        </Pressable>)}
      </Group>
    </View>)}
    {filtering && <Sheet title="Register groups" prominent close={() => setFiltering(false)}>
      <View style={{ gap: 2 }}>
        {filters.map(option => <Pressable key={option.key} testID={option.key} accessibilityRole="button"
          accessibilityState={{ selected: option.selected }} onPress={() => chooseGroup(option.id, option.pinned)}
          style={({ pressed }) => [ui.between, styles.filterRow,
            { backgroundColor: pressed || option.selected ? color.pale : "transparent" }]}>
          <Text style={[ui.label, ui.fill, option.selected && font.semibold, { color: color.text }]}>{option.label}</Text>
          {option.selected && <Check aria-hidden size={18} color={color.text} />}
        </Pressable>)}
      </View>
    </Sheet>}
    {managing && <Sheet title="Manage pins" prominent close={() => setManaging(false)}>
      {pins.error && <Copy small tone="error">{pins.error}</Copy>}
      <View style={{ gap: 2 }}>
        {allowed.map(metric => {
          const pinned = pins.ids.includes(metric.id);
          return <Pressable key={metric.id} testID={"manage-pin-" + metric.id} accessibilityRole="checkbox"
            accessibilityState={{ checked: pinned, disabled: pins.disabled }} accessibilityLabel={(pinned ? "Unpin " : "Pin ") + metric.name}
            disabled={pins.disabled} onPress={() => toggle(metric.id)}
            style={({ pressed }) => [ui.row, styles.pinRow, { backgroundColor: pressed || pinned ? color.pale : "transparent" }]}>
            <RegisterLabel metric={metric} />
            {pinned && <Text style={[styles.sectionLabel, { color: color.muted }]}>Pinned</Text>}
            <Pin aria-hidden size={17} color={color.text} />
          </Pressable>;
        })}
      </View>
    </Sheet>}
  </Page>;
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", borderWidth: StyleSheet.hairlineWidth, padding: 4, borderRadius: 26,
    boxShadow: "0 3px 12px rgba(0, 0, 0, 0.12)" },
  dockBlur: { ...StyleSheet.absoluteFill, borderRadius: 26, overflow: "hidden" },
  tab: { flex: 1, minWidth: 44, minHeight: 52, alignItems: "center", justifyContent: "center", borderRadius: 21, gap: 3, paddingVertical: 4 },
  tabLabel: { ...font.medium, fontSize: 12, lineHeight: 16, textAlign: "center" },
  back: { minHeight: 44, minWidth: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  context: { minHeight: 54, paddingHorizontal: 16, paddingVertical: 4, gap: 10 },
  siteControl: { flex: 1, minWidth: 0, minHeight: 46, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, gap: 6 },
  contextDetail: { flex: 1, minHeight: 44, paddingVertical: 5, justifyContent: "center" },
  siteNames: { flex: 1, minWidth: 0, gap: 1 },
  wordmark: { ...font.medium, fontSize: 14, lineHeight: 20 },
  caption: { ...font.regular, fontSize: 12, lineHeight: 16 },
  sectionLabel: { ...font.medium, fontSize: 12, lineHeight: 16 },
  siteOption: { minHeight: 54, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10 },
  directoryRow: { minHeight: 48, paddingVertical: 6, gap: 10 },
  registerIcon: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  filterRow: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9 },
  pinRow: { minHeight: 50, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10 },
});
