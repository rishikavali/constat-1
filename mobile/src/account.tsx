import { useState } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { isEmbeddedLaunch, updateId } from "expo-updates";
import { ChevronDown, ChevronRight, UserRound } from "lucide-react-native";
import type { Site, Workspace } from "../shared/contracts";
import staging from "../staging.json";
import { apiUrl } from "./client";
import { DetailLine } from "./register";
import { Button, Copy, Group, Page, Sheet, Title, ui, useTheme } from "./ui";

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
  ["Recording", "Use + on On site to record an eligible daily metric. For other entries, open the register and use its Add action."],
  ["History", "Activity registers open to All dates. Use the date filter to narrow the period and Search to find entries across your available history."],
  ["Drafts", "Choose Save draft and leave to keep an unfinished form on this device. Use Resume in Unfinished entry to return to it. Save submits the record."],
  ["Attachments", "Use Camera, Photos or Files where attachments are supported. Tap a saved photo or PDF to open its preview."],
  ["Access", "Read-only sites allow viewing saved records. Ask your site administrator about missing registers, recording permissions or corrections outside your editing window."],
] as const;

export function Account({ profile, role, appearance, setAppearance, signOut }: {
  profile: Workspace["profile"]; role?: Site["role"]; appearance: Appearance;
  setAppearance: (value: Appearance) => void; signOut: () => void;
}) {
  const color = useTheme();
  const [help, setHelp] = useState(false);
  const [technical, setTechnical] = useState(false);
  const [{ version, build }] = useState(installedVersion);
  const { width, fontScale } = useWindowDimensions();
  const stackAppearance = (width - 60) / fontScale < 195;
  return <Page contentContainerStyle={{ gap: 0 }}>
    <View style={[ui.row, { gap: 12, paddingVertical: 10, paddingBottom: 16 }]}>
      <View style={{ width: 48, height: 48, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: color.frame,
        alignItems: "center", justifyContent: "center" }}>
        <UserRound size={26} strokeWidth={1.5} color={color.text} />
      </View>
      <View style={[ui.fill, { gap: 2 }]}>
        <Title>{profile.name}</Title>
        {!!role && <Copy tone="muted">{role}</Copy>}
        {profile.email !== profile.name && <Copy tone="muted" small>{profile.email}</Copy>}
      </View>
    </View>
    <Group raised style={{ padding: 12, gap: 8 }}>
      <Title small>Appearance</Title>
      <View style={[stackAppearance ? ui.stack : ui.row, { gap: 2, borderWidth: StyleSheet.hairlineWidth,
        borderRadius: 12, borderColor: color.frame, padding: 2 }]}>
        {(["system", "light", "dark"] as const).map(mode =>
          <Button key={mode} testID={"appearance-" + mode} label={mode[0].toUpperCase() + mode.slice(1)} flex={!stackAppearance}
            selected={appearance === mode} kind={appearance === mode ? "primary" : "text"} onPress={() => setAppearance(mode)} />)}
      </View>
    </Group>
    <Group raised style={{ paddingHorizontal: 12, marginTop: 10 }}>
      <Button testID="account-help" label="Help" kind="text" leading trailingIcon={ChevronRight} onPress={() => setHelp(true)} />
    </Group>
    <Group raised style={{ paddingHorizontal: 12, paddingTop: 12, marginTop: 10 }}>
      <Title small>About</Title>
      <Copy small tone="muted">Version {version ?? "unavailable"} · Build {build ?? "unavailable"}</Copy>
      <Button testID="account-technical-details" label="Technical details" kind="text" leading subdued expanded={technical}
        trailingIcon={technical ? ChevronDown : ChevronRight} onPress={() => setTechnical(value => !value)} />
      {technical && <View style={{ paddingBottom: 10 }}>
        <DetailLine label="Environment" value={apiUrl === staging.apiUrl ? "Staging" : __DEV__ ? "Development" : "Custom"} />
        <DetailLine label="Running update" value={isEmbeddedLaunch ? "Embedded in this build" : updateId ? "Downloaded update" : "Unavailable"} />
        {!!updateId && <DetailLine testID="account-running-update" label="Update ID" value={updateId} wide />}
      </View>}
    </Group>
    <View style={{ paddingTop: 12 }}>
      <Button testID="account-sign-out" label="Sign out" onPress={signOut} />
    </View>
    {help && <Sheet title="Help" close={() => setHelp(false)}>
      {topics.map(([title, description], index) => <View style={[ui.stack, index > 0 && ui.rule,
        { borderColor: color.line, paddingVertical: 8 }]} key={title}>
        <Title small>{title}</Title>
        <Copy small tone="muted">{description}</Copy>
      </View>)}
    </Sheet>}
  </Page>;
}
