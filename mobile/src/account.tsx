import { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { requireOptionalNativeModule } from "expo";
import { isEmbeddedLaunch, updateId } from "expo-updates";
import { ChevronDown, ChevronRight, CircleHelp, Info, type LucideIcon } from "lucide-react-native";
import type { Site, Workspace } from "../shared/contracts";
import staging from "../staging.json";
import { apiUrl } from "./client";
import { DetailLine } from "./register";
import { Button, Copy, FieldLabel, Group, Page, Sheet, Title, ui, useTheme } from "./ui";
import { font } from "./typography";

export type Appearance = "system" | "light" | "dark";

type EmbeddedAppConfig = { version?: string; ios?: { buildNumber?: string }; android?: { versionCode?: number } };

function installedVersion() {
  // Expo Constants' native config comes from the installed binary. Its public
  // expoConfig can instead come from the running OTA's manifest.
  const native = requireOptionalNativeModule<{
    manifest?: EmbeddedAppConfig | string;
    platform?: { ios?: { buildNumber?: string } };
  }>("ExponentConstants");
  let config: EmbeddedAppConfig | undefined;
  try {
    config = typeof native?.manifest === "string" ? JSON.parse(native.manifest) : native?.manifest;
  } catch { /* Some development runtimes do not provide a valid embedded config. */ }
  return {
    version: config?.version,
    build: Platform.OS === "ios" ? native?.platform?.ios?.buildNumber ?? config?.ios?.buildNumber : config?.android?.versionCode,
  };
}

const topics = [
  ["Recording", "Use Quick Record on On site, or open a register and use its Add action."],
  ["History", "Use the date filter and search to find saved entries."],
  ["Drafts", "Choose Save draft and leave to keep an unfinished form on this device. Use Resume on On site to return to it."],
  ["Attachments", "Choose Camera, Photos, or Files where available. Tap a saved attachment to open its preview."],
  ["Access", "Ask your site administrator about missing sites, registers, or recording access."],
] as const;

function AccountAction({ label, icon: Icon, testID, expanded, onPress }: {
  label: string; icon: LucideIcon; testID: string; expanded?: boolean; onPress: () => void;
}) {
  const color = useTheme();
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return <Pressable accessibilityRole="button" accessibilityState={{ expanded }} testID={testID}
    onPress={onPress} style={({ pressed }) => [ui.row, { paddingVertical: 7, gap: 10, borderRadius: 10,
      backgroundColor: pressed ? color.hover : "transparent" }]}>
    <View style={{ width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: color.pale }}>
      <Icon size={16} color={color.text} aria-hidden />
    </View>
    <View style={ui.fill}><FieldLabel>{label}</FieldLabel></View>
    <Chevron size={15} color={color.text} aria-hidden />
  </Pressable>;
}

export function Account({ profile, role, appearance, setAppearance, signOut }: {
  profile: Workspace["profile"]; role?: Site["role"]; appearance: Appearance;
  setAppearance: (value: Appearance) => void; signOut: () => void;
}) {
  const color = useTheme();
  const [help, setHelp] = useState(false);
  const [technical, setTechnical] = useState(false);
  const [{ version, build }] = useState(installedVersion);
  const { width, fontScale } = useWindowDimensions();
  const stackAppearance = (width - 60) / fontScale < 225;
  const words = (profile.name === profile.email ? profile.email.split("@")[0] : profile.name).trim().split(/\s+/);
  const initials = words.slice(0, 2).map(word => Array.from(word)[0]).join("").toLocaleUpperCase();
  return <Page contentContainerStyle={{ gap: 11 }}>
    <Title>Account</Title>
    <Group style={[ui.row, { padding: 13, gap: 12 }]}>
      <View aria-hidden style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: color.pale,
        alignItems: "center", justifyContent: "center" }}>
        <Text maxFontSizeMultiplier={1.2} style={[ui.heading, font.bold, { color: color.text }]}>{initials}</Text>
      </View>
      <View style={[ui.fill, { gap: 2 }]}>
        <Title small>{profile.name}</Title>
        {profile.email !== profile.name && <Copy tone="muted" small>{profile.email}</Copy>}
        {!!role && <Copy tone="muted" small>{role}</Copy>}
      </View>
    </Group>
    <Group style={{ padding: 12, gap: 8 }}>
      <FieldLabel>Appearance</FieldLabel>
      <View style={[stackAppearance ? ui.stack : ui.row, { gap: 3, borderWidth: StyleSheet.hairlineWidth,
        backgroundColor: color.pale, borderRadius: 12, borderColor: color.line, padding: 3 }]}>
        {(["system", "light", "dark"] as const).map(mode =>
          <Button key={mode} testID={"appearance-" + mode} label={mode[0].toUpperCase() + mode.slice(1)} flex={!stackAppearance}
            selected={appearance === mode} kind="text" subdued onPress={() => setAppearance(mode)} />)}
      </View>
    </Group>
    <Group style={{ paddingHorizontal: 12 }}>
      <AccountAction testID="account-help" label="Help" icon={CircleHelp} onPress={() => setHelp(true)} />
    </Group>
    <Group style={{ paddingHorizontal: 12, paddingVertical: 5 }}>
      <View style={{ paddingTop: 8, paddingBottom: 10, gap: 6 }}>
        <FieldLabel>About</FieldLabel>
        <Copy small tone="muted">Version {version ?? "unavailable"} · Build {build ?? "unavailable"}</Copy>
      </View>
      <View style={[ui.rule, { borderColor: color.line }]}>
        <AccountAction testID="account-technical-details" label="Technical details" icon={Info} expanded={technical}
          onPress={() => setTechnical(value => !value)} />
      </View>
      {technical && <View style={[ui.rule, { borderColor: color.line }]}>
        <DetailLine label="Environment" value={apiUrl === staging.apiUrl ? "Staging" : __DEV__ ? "Development" : "Custom"} />
        <DetailLine label="Running update" value={isEmbeddedLaunch ? "Embedded in this build" : updateId ? "Downloaded update" : "Unavailable"} last={!updateId} />
        {!!updateId && <DetailLine testID="account-running-update" label="Update ID" value={updateId} wide last />}
      </View>}
    </Group>
    <Group style={{ paddingHorizontal: 12, paddingVertical: 3 }}>
      <Button testID="account-sign-out" label="Sign out" kind="text" leading destructive onPress={signOut} />
    </Group>
    {help && <Sheet title="Help" prominent close={() => setHelp(false)}>
      <Group style={{ paddingHorizontal: 12 }}>
        {topics.map(([title, description], index) => <View style={[ui.stack, index > 0 && ui.rule,
          { borderColor: color.line, paddingVertical: 11 }]} key={title}>
          <FieldLabel>{title}</FieldLabel>
          <Copy small tone="muted">{description}</Copy>
        </View>)}
      </Group>
    </Sheet>}
  </Page>;
}

export function SignOutConfirmation({ count, choose }: { count: number; choose: (confirmed: boolean) => void }) {
  const color = useTheme();
  const hasDrafts = count > 0;
  return <Modal transparent animationType="fade" onRequestClose={() => choose(false)}>
    <SafeAreaView style={[ui.fill, { justifyContent: "center", padding: 24, backgroundColor: color.backdrop }]}>
      <View accessibilityViewIsModal style={{ width: "100%", maxWidth: 440, maxHeight: "100%", alignSelf: "center" }}>
        <ScrollView bounces={false} style={{ flexGrow: 0 }}>
          <Group style={{ padding: 16, gap: 10 }}>
            <Title small>Sign out?</Title>
            <Copy tone="muted">{hasDrafts ? `${count} unfinished ${count === 1 ? "draft" : "drafts"} will be removed from this device.`
              : "You’ll need to sign in again to use ConStat."}</Copy>
            <Button testID="confirm-sign-out" label={hasDrafts ? "Sign out and remove drafts" : "Sign out"}
              kind="primary" destructive onPress={() => choose(true)} />
            <Button label="Go back" onPress={() => choose(false)} />
          </Group>
        </ScrollView>
      </View>
    </SafeAreaView>
  </Modal>;
}
