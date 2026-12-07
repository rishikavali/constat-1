import { useState, type ComponentRef, type RefObject } from "react";
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { BlurTargetView, BlurView } from "expo-blur";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, List, ListFilter, LockKeyhole, Pin, PinOff, UserRound } from "lucide-react-native";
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

export function SectionTabs({ active, select, disabled, backdrop }: {
  active: Section; select?: (section: Section) => void; disabled?: boolean;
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
      return <Pressable key={id} testID={testID} accessibilityRole="tab" accessibilityLabel={label}
        disabled={disabled} accessibilityState={{ selected, disabled }} onPress={() => { Keyboard.dismiss(); select?.(id); }}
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

export function SiteHeader({ site, choose, back, loading, detailTitle, backID, backLabel, onSite }: {
  site?: Site; choose?: () => void; back?: () => void; loading?: boolean; detailTitle?: string; backID?: string; backLabel?: string; onSite?: boolean;
}) {
  const color = useTheme();
  const siteLabel = site?.name ?? (loading ? "Opening site…" : "No site assigned");
  const label = [site?.companyName, "Current site", siteLabel].filter(Boolean).join(", ");
  function switchSite() { Keyboard.dismiss(); choose?.(); }
  if (onSite && site && choose) return <Pressable testID="site-switcher" accessibilityRole="button" accessibilityLabel={label}
    onPress={switchSite} style={({ pressed }) => [ui.row, { marginHorizontal: 20, minHeight: 54, paddingVertical: 5,
      borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: pressed ? color.hover : color.background }]}>
    <View style={{ width: 44 }} />
    <View style={[ui.fill, { alignItems: "center", minWidth: 0 }]}>
      {site.companyName && <Text numberOfLines={1} style={[ui.label, font.semibold, { color: color.text }]}>{site.companyName}</Text>}
      <Text numberOfLines={2} style={[site.companyName ? ui.small : ui.label, { color: site.companyName ? color.muted : color.text,
        textAlign: "center" }]}>{siteLabel}</Text>
    </View>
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
  return <Sheet title="Switch site" close={close} avoidKeyboard
    footer={<SearchInput testID="site-search" value={search} change={setSearch} placeholder="Search sites" floating />}>
    {loading && <Loading label="Loading other sites…" />}
    {error && <Failure message={error} retry={retry} />}
    {!loading && !error && !companies.size && <Copy tone="muted">No matching sites.</Copy>}
    {[...companies].map(([company, options]) => <View key={company}>
      {!!company && <Text accessibilityRole="header" style={[ui.small, font.medium,
        { color: color.muted, paddingTop: 8, paddingBottom: 4 }]}>{company}</Text>}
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
  const rows = (selectedGroup?.metrics ?? allowed).filter(metric =>
    (!pinnedOnly || pins.ids.includes(metric.id)) && terms.every(term => metric.name.toLocaleLowerCase().includes(term)));
  const toggle = (id: string) => { void pins.toggle(id).then(changed => { if (changed) feedback(); }); };
  function chooseGroup(id: string, pinned = false) {
    setGroupFilter(id);
    setPinnedOnly(pinned);
    setFiltering(false);
  }
  return <Page search={<RegisterSearch testID="navigation-search" value={search} change={setSearch} label="Search registers" />} pullRefresh={pullRefresh}>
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
    <ReadFailure error={error} data={groups} reload={reload} />
    {!managing && pins.error && <Copy small tone="error">{pins.error}</Copy>}
    {groups && !rows.length && <Copy tone="muted">{search.trim() || pinnedOnly ? "No matching registers." : "No tracking access assigned."}</Copy>}
    {!!rows.length && <Group raised style={{ paddingHorizontal: 10 }}>
      {rows.map((metric, index) => <View key={metric.id} style={[styles.directoryRow, index > 0 && ui.rule, { borderColor: color.line }]}>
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
  siteOption: { minHeight: 56, paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  directoryRow: { paddingVertical: 2 },
});
