import { useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import {
  Check, ChevronDown, ChevronLeft, ChevronRight, HardHat, List, LockKeyhole, NotebookPen,
  Package, SlidersHorizontal, Truck, UserRound, Users, Wallet, Warehouse, type LucideIcon,
} from "lucide-react-native";
import type { Metric, MetricGroup, Site } from "../shared/contracts";
import { Copy, Failure, Loading, Page, SearchInput, Sheet, Title, ui, useTheme } from "./ui";

export type Section = "on-site" | "registers" | "account";

const groupIcons: Record<string, LucideIcon> = {
  Machinery: Truck, Attendance: Users, Materials: Package, Accounts: Wallet,
  "Daily Work": NotebookPen, "Work Diary": NotebookPen, "Site Operations": Warehouse,
};
const tabs = [
  { id: "on-site", label: "On site", icon: HardHat, testID: "navigation-on-site" },
  { id: "registers", label: "Registers", icon: List, testID: "navigation-open" },
  { id: "account", label: "Account", icon: UserRound, testID: "account-open" },
] as const;

export function SectionTabs({ active, select, disabled }: { active: Section; select?: (section: Section) => void; disabled?: boolean }) {
  const color = useTheme();
  return <View accessibilityRole="tablist" style={[styles.tabs, { borderColor: color.line, backgroundColor: color.background }]}>
    {tabs.map(({ id, label, icon: Icon, testID }) => {
      const selected = id === active;
      const ink = selected ? color.text : color.muted;
      return <Pressable key={id} testID={testID} accessibilityRole="tab" accessibilityLabel={label}
        disabled={disabled} accessibilityState={{ selected, disabled }} onPress={() => { Keyboard.dismiss(); select?.(id); }}
        style={({ pressed }) => [styles.tab, { backgroundColor: pressed ? color.hover : color.background }]}>
        <Icon size={20} color={ink} strokeWidth={selected ? 2.5 : 1.7} />
        <Text style={[ui.small, { color: ink, fontWeight: selected ? "700" : "500" }]}>{label}</Text>
      </Pressable>;
    })}
  </View>;
}

export function BackButton({ back, testID = "detail-back" }: { back: () => void; testID?: string }) {
  const color = useTheme();
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel="Back" onPress={back}
    style={({ pressed }) => [styles.back, { backgroundColor: pressed ? color.hover : "transparent" }]}>
    <ChevronLeft size={24} color={color.text} />
  </Pressable>;
}

export function SiteHeader({ site, choose, back, loading }: { site?: Site; choose?: () => void; back?: () => void; loading?: boolean }) {
  const color = useTheme();
  const siteLabel = site?.name ?? (loading ? "Opening site…" : "No site assigned");
  return <View style={[ui.row, styles.context, { borderColor: color.line, backgroundColor: color.background }]}>
    {back && <BackButton back={back} />}
    <Pressable testID="site-switcher" accessibilityRole="button" disabled={!site}
      accessibilityLabel={[site?.companyName, "Current site", siteLabel].filter(Boolean).join(", ")}
      accessibilityState={{ disabled: !site }} onPress={() => { Keyboard.dismiss(); choose?.(); }}
      style={({ pressed }) => [ui.between, styles.siteControl, { backgroundColor: pressed ? color.hover : "transparent" }]}>
      <View style={styles.siteNames}>
        {!!site?.companyName && <Text numberOfLines={1} style={[ui.small, { color: color.muted }]}>{site.companyName}</Text>}
        <Text numberOfLines={2} style={[ui.heading, { color: color.text }]}>{siteLabel}</Text>
      </View>
      {site && <ChevronDown size={17} color={color.text} />}
    </Pressable>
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
  return <Sheet title="Switch site" close={close} avoidKeyboard>
    <SearchInput testID="site-search" value={search} change={setSearch} placeholder="Search sites" />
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

export function RegisterDirectory({ active, groups, loading, error, retry, openMetric }: {
  active?: string; groups?: MetricGroup[]; loading: boolean; error?: string; retry: () => void; openMetric: (metric: Metric) => void;
}) {
  const color = useTheme();
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [searchExpanded, setSearchExpanded] = useState<Record<string, boolean>>({});
  const query = search.trim().toLocaleLowerCase();
  const navigation = groups?.flatMap(group => {
    const groupMatches = group.name.toLocaleLowerCase().includes(query);
    const metrics = group.metrics.filter(metric => metric.screen !== "later" &&
      (groupMatches || metric.name.toLocaleLowerCase().includes(query)));
    return metrics.length ? [{ ...group, metrics }] : [];
  }) ?? [];
  return <Page contentContainerStyle={{ gap: 10 }}>
    <Title>Registers</Title>
    <SearchInput testID="navigation-search" value={search}
      change={value => { setSearch(value); setSearchExpanded({}); }} placeholder="Search registers" />
    {loading && <Loading label="Loading tracking areas…" />}
    {error && <Failure message={error} retry={retry} />}
    {groups && !navigation.length && <Copy tone="muted">{query ? "No matching registers." : "No tracking access assigned."}</Copy>}
    <View>
      {navigation.map(group => {
        const open = query ? (searchExpanded[group.id] ?? true)
          : (expanded[group.id] ?? (group.metrics.some(metric => metric.id === active) ||
          ["Machinery", "Attendance", "Materials"].includes(group.id)));
        const Icon = groupIcons[group.id] ?? SlidersHorizontal;
        const Chevron = open ? ChevronDown : ChevronRight;
        return <View key={group.id} style={{ borderBottomWidth: 1, borderColor: color.line }}>
          <Pressable testID={"navigation-group-" + group.id} accessibilityRole="button" accessibilityState={{ expanded: open }}
            onPress={() => (query ? setSearchExpanded : setExpanded)(state => ({ ...state, [group.id]: !open }))}
            style={({ pressed }) => [ui.row, styles.group, { backgroundColor: pressed ? color.hover : "transparent" }]}>
            <Icon size={19} color={color.text} />
            <Text style={[ui.label, { flex: 1, color: color.text, fontSize: 16 }]}>{group.name}</Text>
            <Chevron size={16} color={color.text} />
          </Pressable>
          {open && <View style={{ paddingLeft: 29 }}>
            {group.metrics.map((metric, index) => <Pressable key={metric.id} testID={"navigation-metric-" + metric.id}
              accessibilityRole="button" accessibilityState={{ selected: metric.id === active }}
              onPress={() => { Keyboard.dismiss(); openMetric(metric); }}
              style={({ pressed }) => [ui.between, styles.register, { borderColor: color.line, borderTopWidth: index ? 1 : 0,
                backgroundColor: pressed ? color.hover : "transparent" }]}>
              <Text style={[ui.copy, { flex: 1, color: color.text, fontWeight: metric.id === active ? "700" : "400" }]}>{metric.name}</Text>
              <ChevronRight size={15} color={color.muted} />
            </Pressable>)}
          </View>}
        </View>;
      })}
    </View>
  </Page>;
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", borderTopWidth: 1, paddingHorizontal: 10 },
  tab: { flex: 1, minHeight: 56, alignItems: "center", justifyContent: "center", gap: 3, paddingVertical: 5 },
  back: { minHeight: 44, minWidth: 44, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  context: { borderBottomWidth: 1, paddingHorizontal: 16, gap: 3 },
  siteControl: { flex: 1, minHeight: 54, paddingVertical: 6 },
  siteNames: { flex: 1, minWidth: 0, gap: 1 },
  siteOption: { minHeight: 56, paddingVertical: 8, paddingHorizontal: 10, borderBottomWidth: 1 },
  group: { minHeight: 46, gap: 10, paddingVertical: 5, paddingRight: 4 },
  register: { minHeight: 44, paddingVertical: 5, paddingRight: 4 },
});
