import { useState } from "react";
import {
  Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
} from "react-native";
import {
  ChevronDown, ChevronRight, CircleAlert, CircleHelp, ClipboardCheck, Fuel, Gauge, HardHat, Menu,
  Moon, NotebookPen, Package, Settings2, SlidersHorizontal, Sun, Truck, UserRound, Users, Wallet, Warehouse, X,
  type LucideIcon,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Metric, MetricGroup, Site } from "../shared/contracts";
import { Brand } from "./brand";
import { Button, Copy, Failure, Loading, SearchInput, ui, useTheme } from "./ui";

export type AccountPanel = "account" | "appearance" | "help";

// Match the workspace’s tracking group and register icons. Custom groups and
// registers use the same fallback as the website.
const groupIcons: Record<string, LucideIcon> = {
  Machinery: Truck,
  Attendance: SlidersHorizontal,
  Materials: Package,
  Accounts: Wallet,
  "Daily Work": NotebookPen,
  "Work Diary": NotebookPen,
  "Site Operations": Warehouse,
};
const registerIcons: Record<string, LucideIcon> = {
  machinery: Truck,
  diesel: Fuel,
  "daily-machinery-usage": Gauge,
  employees: Users,
  attendance: ClipboardCheck,
  labour: HardHat,
  accounts: Wallet,
  "work-log": NotebookPen,
  "daily-work-notes": NotebookPen,
  stores: Warehouse,
  issues: CircleAlert,
};

export function SiteHeader({ site, openDrawer, openProject, openAccount, compactContext }: {
  site?: Site; openDrawer: () => void; openProject: () => void; openAccount: (panel: AccountPanel) => void; compactContext?: boolean;
}) {
  const color = useTheme();
  const { width } = useWindowDimensions();
  const ThemeIcon = color.mode === "dark" ? Moon : Sun;
  return <View style={{ backgroundColor: color.background }}>
    <View style={[ui.row, styles.header, { borderColor: color.line }]}>
      <Button testID="navigation-open" icon={Menu} kind="text" subdued accessibilityLabel="Open navigation" onPress={openDrawer} />
      <View style={{ flex: 1, minWidth: 0 }}><Brand /></View>
      {width >= 375 && <Button icon={ThemeIcon} kind="text" subdued accessibilityLabel="Appearance"
        onPress={() => openAccount("appearance")} />}
      {width >= 390 && <Button icon={CircleHelp} kind="text" subdued accessibilityLabel="Help"
        onPress={() => openAccount("help")} />}
      <Button testID="account-open" icon={UserRound} accessibilityLabel="Account" onPress={() => openAccount("account")} />
    </View>
    <View style={[styles.context, { borderColor: color.line }, compactContext && { paddingTop: 0, paddingBottom: 0 }]}>
      {!compactContext && <View style={{ gap: 2 }}>
        <Text style={[ui.small, styles.contextLabel, { color: color.subtle }]}>Company</Text>
        <Text style={[ui.label, { color: color.text }]}>{site?.companyName || "—"}</Text>
      </View>}
      <View>
        {!compactContext && <Text style={[ui.small, styles.contextLabel, { color: color.subtle }]}>Current project</Text>}
        <Pressable testID="site-switcher" accessibilityRole="button" accessibilityLabel={"Current project, " + (site?.name ?? "no site assigned")}
          accessibilityState={{ disabled: !site }} disabled={!site} onPress={openProject} style={({ pressed }) =>
            [ui.between, { minHeight: 44, opacity: pressed ? 0.65 : 1 }]}>
          <Text style={[ui.label, { color: color.text, flex: 1 }]}>{site?.name ?? "No site assigned"}</Text>
          {site && <ChevronDown size={16} color={color.muted} />}
        </Pressable>
      </View>
    </View>
  </View>;
}

function NavItem({ icon: Icon, label, onPress, selected = false, expanded, inset, testID }: {
  icon: LucideIcon; label: string; onPress: () => void; selected?: boolean; expanded?: boolean; inset?: boolean; testID?: string;
}) {
  const color = useTheme();
  const [focused, setFocused] = useState(false);
  const ink = selected ? color.selectedText : color.muted;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ selected, expanded }} onPress={onPress}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ pressed }) => [ui.row, styles.navItem, {
      paddingLeft: inset ? 24 : 11, backgroundColor: selected ? color.selected : pressed ? color.hover : "transparent",
      borderColor: focused ? color.focus : selected ? color.selectedBorder : "transparent",
    }]}>
    <Icon size={17} color={ink} />
    <Text style={[ui.label, { color: ink, flex: 1, fontWeight: expanded === undefined ? "500" : "600" }]}>{label}</Text>
    {expanded !== undefined && <Chevron size={15} color={ink} />}
  </Pressable>;
}

export function NavigationDrawer({ active, groups, loading, error, retry, close, home, openMetric, openAccount }: {
  active: string; groups?: MetricGroup[]; loading: boolean; error?: string; retry: () => void; close: () => void;
  home: () => void; openMetric: (metric: Metric) => void; openAccount: (panel: AccountPanel) => void;
}) {
  const color = useTheme();
  const { top } = useSafeAreaInsets();
  const [search, setSearch] = useState("");
  const [preferences, setPreferences] = useState(active === "account");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const query = search.trim().toLocaleLowerCase();
  const navigation = groups?.flatMap(group => {
    const groupMatches = group.name.toLocaleLowerCase().includes(query);
    const metrics = group.metrics.filter(metric => metric.screen !== "later" &&
      (groupMatches || metric.name.toLocaleLowerCase().includes(query)));
    return metrics.length ? [{ ...group, metrics }] : [];
  }) ?? [];
  const go = (action: () => void) => {
    Keyboard.dismiss();
    close();
    action();
  };
  const ThemeIcon = color.mode === "dark" ? Moon : Sun;
  return <KeyboardAvoidingView accessibilityViewIsModal
    behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={top}
    style={[StyleSheet.absoluteFill, { backgroundColor: color.background, padding: 16, gap: 10 }]}>
    <View style={[ui.between, { gap: 6 }]}>
      <Brand drawer />
      <Text style={[ui.small, styles.beta, { borderColor: color.frame, color: color.muted }]}>BETA</Text>
      <View style={ui.fill} />
      <Button testID="navigation-close" label="Close" icon={X} onPress={() => go(() => {})} />
    </View>
    <NavItem testID="navigation-on-site" icon={ClipboardCheck} label="On site" selected={active === "on-site"} onPress={() => go(home)} />
    <SearchInput testID="navigation-search" value={search} change={setSearch} placeholder="Search" label="Search navigation" />
    <ScrollView style={ui.fill} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 7, paddingTop: 3, paddingBottom: 8 }}>
      {loading && <Loading label="Loading tracking areas…" />}
      {error && <Failure message={error} retry={retry} />}
      {groups && !navigation.length && <Copy tone="muted">{query ? "No matching registers." : "No tracking access assigned."}</Copy>}
      {navigation.map(group => {
        const open = !!query || (expanded[group.id] ?? group.metrics.some(metric => metric.id === active));
        const Icon = groupIcons[group.id] ?? SlidersHorizontal;
        // When a group name matches search, all of its permitted registers are available.
        return <View key={group.id} style={{ gap: 3 }}>
          <NavItem testID={"navigation-group-" + group.id} label={group.name} icon={Icon} expanded={open} onPress={() => {
            if (query) setSearch("");
            setExpanded(current => ({ ...current, [group.id]: !open }));
          }} />
          {open && group.metrics.map(metric => <NavItem key={metric.id} testID={"navigation-metric-" + metric.id} icon={registerIcons[metric.id] ?? Icon}
            label={metric.name} selected={active === metric.id} onPress={() => go(() => openMetric(metric))} inset />)}
        </View>;
      })}
    </ScrollView>
    <NavItem label="Settings" icon={Settings2} expanded={preferences} selected={active === "account" && !preferences}
      onPress={() => setPreferences(value => !value)} />
    {preferences && <>
      <NavItem label="Account" icon={UserRound} selected={active === "account"} onPress={() => go(() => openAccount("account"))} inset />
      <NavItem label="Appearance" icon={ThemeIcon} onPress={() => go(() => openAccount("appearance"))} inset />
    </>}
    <View style={[ui.between, { borderTopWidth: 1, borderColor: color.line, paddingTop: 4 }]}>
      <Button icon={ThemeIcon} kind="text" subdued accessibilityLabel="Appearance" onPress={() => go(() => openAccount("appearance"))} />
      <Button icon={CircleHelp} kind="text" subdued accessibilityLabel="Help" onPress={() => go(() => openAccount("help"))} />
    </View>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, minHeight: 52, gap: 3, borderBottomWidth: 1 },
  context: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 5, gap: 8, borderBottomWidth: 1 },
  contextLabel: { fontSize: 10, letterSpacing: 0.45 },
  navItem: { minHeight: 44, gap: 10, paddingRight: 12, borderWidth: 1, borderRadius: 7 },
  beta: { fontSize: 8, lineHeight: 13, letterSpacing: 0.6, borderWidth: 1, borderRadius: 4, paddingHorizontal: 4 },
});
